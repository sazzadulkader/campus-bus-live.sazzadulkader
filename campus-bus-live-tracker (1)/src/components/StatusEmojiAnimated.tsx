import type { BusAvailabilityState } from '../types/bus';

interface StatusEmojiAnimatedProps {
  status: BusAvailabilityState;
  size?: 'xs' | 'sm' | 'md';
}

export function StatusEmojiAnimated({
  status,
  size = 'sm',
}: StatusEmojiAnimatedProps) {
  const boxClass =
    size === 'xs'
      ? 'w-5 h-5 text-[13px]'
      : size === 'md'
      ? 'w-9 h-9 text-[22px]'
      : 'w-7 h-7 text-[18px]';

  const glyph =
    status === 'active' ? '😎' : status === 'inactive' ? '🫣' : '😯';

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${boxClass}`}
      aria-hidden="true"
    >
      <span className="leading-none">{glyph}</span>
    </span>
  );
}
