import { LockKeyhole } from 'lucide-react';

export function Brand() {
    return (
        <span className="inline-flex shrink-0 items-center gap-2.5 text-lg font-semibold">
            <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
                <LockKeyhole className="size-5" aria-hidden="true" />
            </span>
            Farm
        </span>
    );
}
