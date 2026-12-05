export function Spark({ size = 28, className = '' }: { size?: number; className?: string }) {
    return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => <path key={angle} d="M16 2V10" stroke="currentColor" strokeWidth={angle % 90 === 0 ? 2.3 : 1.7} strokeLinecap="round" transform={`rotate(${angle} 16 16)`} />)}
        <circle cx="16" cy="16" r="2.5" fill="currentColor" />
    </svg>;
}

