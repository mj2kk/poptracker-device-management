import { Check, ChevronDown, ChevronUp, Smartphone } from 'lucide-react';
import { Progress, Select } from 'radix-ui';
import type { Phone } from './metrics';
import { formatCount } from './metrics';

export function CollectionSelect({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}) {
    return (
        <div className="pf-picker">
            <span>{label}</span>
            <Select.Root value={value} onValueChange={onChange}>
                <Select.Trigger className="pf-picker-trigger" aria-label={label}>
                    <Select.Value />
                    <Select.Icon asChild>
                        <ChevronDown size={15} />
                    </Select.Icon>
                </Select.Trigger>
                <Select.Portal>
                    <Select.Content
                        className="pf-picker-menu"
                        position="popper"
                        sideOffset={5}
                        collisionPadding={8}
                    >
                        <Select.ScrollUpButton>
                            <ChevronUp size={14} />
                        </Select.ScrollUpButton>
                        <Select.Viewport>
                            {options.map((option) => (
                                <Select.Item
                                    key={option.value}
                                    value={option.value}
                                    className="pf-picker-item"
                                >
                                    <Select.ItemText>{option.label}</Select.ItemText>
                                    <Select.ItemIndicator>
                                        <Check size={15} />
                                    </Select.ItemIndicator>
                                </Select.Item>
                            ))}
                        </Select.Viewport>
                        <Select.ScrollDownButton>
                            <ChevronDown size={14} />
                        </Select.ScrollDownButton>
                    </Select.Content>
                </Select.Portal>
            </Select.Root>
        </div>
    );
}

export function PhoneVolumes({
    phones,
    device,
    select,
}: {
    phones: Phone[];
    device: string;
    select: (id: string) => void;
}) {
    const all = phones.reduce((sum, p) => sum + p.n, 0);
    return (
        <section className="pf-journal pf-compare" aria-label="Операции по телефонам">
            <header>
                <h2>Операции по телефонам</h2>
                <span>{formatCount(all)} всего</span>
            </header>
            <ul>
                {phones.map((phone) => {
                    const id = phone.device_id ?? 'unassigned';
                    const name = phone.display_name ?? phone.device_id ?? 'Телефон не указан';
                    const percent = all ? (100 * phone.n) / all : 0;
                    const selected = id === device;
                    return (
                        <li key={id}>
                            <button
                                type="button"
                                className="pf-phone-choice"
                                aria-pressed={selected}
                                aria-label={name + ', ' + formatCount(phone.n) + ' операций'}
                                onClick={() => select(selected ? 'all' : id)}
                            >
                                <span className="pf-phone-icon">
                                    {selected ? <Check size={16} /> : <Smartphone size={16} />}
                                </span>
                                <span className="pf-phone-amount">
                                    <span>{name}</span>
                                    <b>{formatCount(phone.n)}</b>
                                </span>
                                <Progress.Root
                                    asChild
                                    value={percent}
                                    max={100}
                                    aria-label={'Доля операций ' + name}
                                >
                                    <span className="pf-phone-track">
                                        <Progress.Indicator asChild>
                                            <i
                                                style={{
                                                    transform:
                                                        'translateX(' + (percent - 100) + '%)',
                                                }}
                                            />
                                        </Progress.Indicator>
                                    </span>
                                </Progress.Root>
                                <small>
                                    {percent.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%
                                </small>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
