import '../css/app.css';
import { createInertiaApp } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

createInertiaApp({
    title: (title) => title ? `${title} · Farm` : 'Farm',
    resolve: async (name) => (await resolvePageComponent<{ default: ComponentType }>(
        `./pages/${name}.tsx`,
        import.meta.glob<{ default: ComponentType }>(['./pages/auth/login.tsx', './pages/farm-dashboard.tsx']),
    )).default,
    setup({ el, App, props }) {
        createRoot(el).render(<StrictMode><App {...props} /></StrictMode>);
    },
    progress: { color: '#17644e' },
});
