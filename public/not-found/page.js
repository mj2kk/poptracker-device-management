// У прямой ссылки может не быть предыдущей страницы. В таком случае работает обычная ссылка на главную.
const backLink = document.querySelector('[data-go-back]');
backLink?.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
    }

    const hasPreviousPage = document.referrer !== '' && history.length > 1;
    const canReturn = window.navigation?.canGoBack || hasPreviousPage;
    if (canReturn) {
        event.preventDefault();
        history.back();
    }
});

// Собственная Canvas 2D-интерпретация Letter Glitch: https://reactbits.dev/backgrounds/letter-glitch
// Ошибка открывается отдельно от React-приложения, даже если его сборка недоступна.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+=.:*<>';
const colors = ['#b5eb83', '#dcff9e', '#79cca2', '#a8cd8e', '#a8a3d8'];
const cellWidth = 9;
const cellHeight = 12;

function randomGlyph() {
    return alphabet[Math.floor(Math.random() * alphabet.length)];
}

// Для каждой ячейки оставляем ближайшую к зрителю поверхность кольца.
// Освещение определяет яркость букв, поэтому рисунок сохраняется при их замене.
function projectRing(cells, columns, rows, width, height) {
    const compact = width <= 680;
    const centerX = width * (compact ? 0.83 : 0.75);
    const centerY = height * (compact ? 0.30 : 0.51);
    const scale = Math.min(width * (compact ? 0.26 : 0.205), height * 0.53);
    const tilt = 0.83;
    const twist = -0.46;
    const cosTilt = Math.cos(tilt);
    const sinTilt = Math.sin(tilt);
    const cosTwist = Math.cos(twist);
    const sinTwist = Math.sin(twist);

    for (let around = 0; around < Math.PI * 2; around += 0.018) {
        const cosAround = Math.cos(around);
        const sinAround = Math.sin(around);
        for (let tube = 0; tube < Math.PI * 2; tube += 0.055) {
            const cosTube = Math.cos(tube);
            const sinTube = Math.sin(tube);
            const radius = 0.72 + 0.31 * cosTube;
            const x = radius * cosAround;
            const y = radius * sinAround * cosTilt - 0.31 * sinTube * sinTilt;
            const depth = radius * sinAround * sinTilt + 0.31 * sinTube * cosTilt;
            const column = Math.floor((centerX + scale * (x * cosTwist - y * sinTwist)) / cellWidth);
            const row = Math.floor((centerY + scale * (x * sinTwist + y * cosTwist)) / cellHeight);
            if (column < 0 || row < 0 || column >= columns || row >= rows) {
                continue;
            }

            const cell = cells[row * columns + column];
            if (depth <= cell.depth) {
                continue;
            }
            const light = Math.max(0, -0.32 * cosAround * cosTube - 0.55 * sinAround * cosTube + 0.77 * sinTube);
            cell.depth = depth;
            cell.opacity = 0.21 + 0.77 * light;
            cell.color = light > 0.72 ? colors[1] : colors[0];
        }
    }
}

function startLetterField(canvas) {
    const context = canvas.getContext('2d');
    if (!context) {
        return;
    }

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const scene = canvas.parentElement;
    const toggle = scene.querySelector('[data-motion-toggle]');
    let cells = [];
    let columns = 0;
    let timer = null;
    let paused = false;
    let onScreen = true;
    const pointer = { x: -1000, y: -1000 };

    function drawCell(cell, highlight = false) {
        context.clearRect(cell.x, cell.y, cellWidth, cellHeight);
        context.globalAlpha = highlight ? 0.92 : cell.opacity;
        context.fillStyle = highlight ? colors[2] : cell.color;
        context.fillText(cell.glyph, cell.x, cell.y + 1);
    }

    function resize() {
        const { width, height } = canvas.getBoundingClientRect();
        const resolution = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * resolution);
        canvas.height = Math.round(height * resolution);
        context.setTransform(resolution, 0, 0, resolution, 0, 0);
        context.font = '10px ui-monospace, Menlo, Consolas, monospace';
        context.textBaseline = 'top';
        columns = Math.ceil(width / cellWidth);
        const rows = Math.ceil(height / cellHeight);
        cells = Array.from({ length: columns * rows }, (_, index) => {
            const x = (index % columns) * cellWidth;
            const strength = x / Math.max(width, 1);
            return {
                x,
                y: Math.floor(index / columns) * cellHeight,
                glyph: randomGlyph(),
                opacity: (0.025 + 0.16 * strength * strength) * Math.random(),
                color: colors[Math.floor(Math.random() * colors.length)],
                depth: -Infinity,
            };
        });
        projectRing(cells, columns, rows, width, height);
        cells.forEach((cell) => drawCell(cell));
    }

    function flicker() {
        // Перерисовываем только изменившиеся ячейки; неподвижная часть поля остаётся в canvas.
        for (let count = 0; count < cells.length * 0.032; count++) {
            const cell = cells[Math.floor(Math.random() * cells.length)];
            cell.glyph = randomGlyph();
            const nearPointer = Math.hypot(cell.x - pointer.x, cell.y - pointer.y) < 60;
            drawCell(cell, nearPointer);
        }
    }

    function updateMotion() {
        window.clearInterval(timer);
        timer = null;
        toggle.hidden = motion.matches;
        toggle.setAttribute('aria-pressed', String(paused));
        toggle.setAttribute('aria-label', paused ? 'Включить анимацию фона' : 'Приостановить анимацию фона');
        if (onScreen && !document.hidden && !paused && !motion.matches) {
            timer = window.setInterval(flicker, 110);
        }
    }

    toggle.addEventListener('click', () => {
        paused = !paused;
        updateMotion();
    });
    scene.addEventListener('pointermove', (event) => {
        const bounds = canvas.getBoundingClientRect();
        pointer.x = event.clientX - bounds.left;
        pointer.y = event.clientY - bounds.top;
    });
    scene.addEventListener('pointerleave', () => {
        pointer.x = -1000;
        pointer.y = -1000;
    });
    scene.addEventListener('pointerdown', (event) => {
        if (event.target.closest('a, button') || !timer) {
            return;
        }
        const bounds = canvas.getBoundingClientRect();
        const firstRow = Math.floor((event.clientY - bounds.top) / cellHeight);
        // Клик на фоне ненадолго подсвечивает разрыв строки рядом с указателем.
        const firstCol = Math.floor((event.clientX - bounds.left) / cellWidth);
        const start = firstRow * columns + Math.max(0, firstCol - 7);
        const end = firstRow * columns + Math.min(columns, firstCol + 8);
        const stripe = cells.slice(start, end);
        stripe.forEach((cell) => drawCell(cell, true));
        setTimeout(() => stripe.forEach((cell) => drawCell(cell)), 200);
    });

    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        updateMotion();
    }).observe(scene);
    motion.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateMotion);
    resize();
    updateMotion();
}

const letterField = document.querySelector('.letter-field');
if (letterField) {
    startLetterField(letterField);
}
