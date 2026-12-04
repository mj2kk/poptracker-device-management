import type { ComponentProps } from 'react';

export function Alert(props: ComponentProps<'div'>) {
    return <div role="alert" data-slot="alert" {...props} />;
}

export function AlertTitle(props: ComponentProps<'div'>) {
    return <div data-slot="alert-title" {...props} />;
}

export function AlertDescription(props: ComponentProps<'div'>) {
    return <div data-slot="alert-description" {...props} />;
}
