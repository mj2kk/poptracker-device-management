import { Head, useForm, usePage } from '@inertiajs/react';
import { ArrowRight, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { SharedProps } from '@/types';

export default function Login() {
    const { urls } = usePage<SharedProps>().props;
    const form = useForm({ username: '', password: '', remember: false });
    const [showPassword, setShowPassword] = useState(false);
    const error = form.errors.username || form.errors.password || form.errors.remember;

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        form.post(urls.login, { onFinish: () => form.reset('password') });
    }

    return (
        <TooltipProvider>
            <Head title="Вход" />
            <div className="flex min-h-svh flex-col bg-background">
                <header className="px-6 py-7 sm:px-9"><Brand /></header>
                <main className="grid flex-1 place-items-center px-6 pt-8 pb-20 sm:pb-28">
                    <section className="w-full max-w-[368px]" aria-labelledby="login-title">
                        <h1 id="login-title" className="mb-8 text-[28px] leading-tight font-semibold">Вход</h1>
                        {error && <div id="login-error" role="alert" className="mb-6 border-l-2 border-destructive bg-destructive/5 px-3.5 py-3 text-sm leading-relaxed break-words text-destructive">{error}</div>}
                        <form onSubmit={submit} className="space-y-5">
                            <div className="space-y-2">
                                <Label htmlFor="username">Логин</Label>
                                <Input id="username" name="username" value={form.data.username} onChange={(event) => form.setData('username', event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={80} required autoFocus className="h-11 text-base" aria-invalid={!!form.errors.username} aria-describedby={form.errors.username ? 'login-error' : undefined} />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="password">Пароль</Label>
                                <div className="relative">
                                    <Input id="password" name="password" type={showPassword ? 'text' : 'password'} value={form.data.password} onChange={(event) => form.setData('password', event.target.value)} autoComplete="current-password" maxLength={4096} required className="h-11 pr-12 text-base" aria-invalid={!!form.errors.password} aria-describedby={form.errors.password ? 'login-error' : undefined} />
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <Button type="button" variant="ghost" size="icon" className="absolute top-0.5 right-0.5 size-10" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={showPassword} aria-controls="password">
                                                {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                                            </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>{showPassword ? 'Скрыть пароль' : 'Показать пароль'}</TooltipContent>
                                    </Tooltip>
                                </div>
                            </div>
                            <div className="flex min-h-6 items-center gap-2.5 pb-2">
                                <Checkbox id="remember" name="remember" checked={form.data.remember} onCheckedChange={(checked) => form.setData('remember', checked === true)} />
                                <Label htmlFor="remember" className="cursor-pointer font-normal text-muted-foreground">Запомнить меня</Label>
                            </div>
                            <Button type="submit" disabled={form.processing} aria-busy={form.processing} className="h-11 w-full gap-3">
                                {form.processing ? 'Вход…' : 'Войти'}
                                {form.processing ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
                            </Button>
                        </form>
                    </section>
                </main>
            </div>
        </TooltipProvider>
    );
}
