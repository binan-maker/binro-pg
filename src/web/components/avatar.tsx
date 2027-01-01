const AVATAR_BG_CLASSES = [
  'bg-violet-600 text-white',
  'bg-blue-600 text-white',
  'bg-emerald-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-indigo-600 text-white',
];

function getInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed[0].toUpperCase() : '?';
}

function getColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_BG_CLASSES.length;
  }
  return AVATAR_BG_CLASSES[Math.abs(hash) % AVATAR_BG_CLASSES.length];
}

export function Avatar({
  name,
  size = 44,
  className = '',
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size, fontSize: Math.max(14, Math.round(size * 0.42)) };
  return (
    <div
      style={style}
      className={`shrink-0 rounded-full flex items-center justify-center font-semibold select-none ${getColorClass(name)} ${className}`}
      aria-hidden="true">
      {getInitial(name)}
    </div>
  );
}
