import { useAvatar } from "@/lib/avatar";

export function UserAvatar({ path, name, className = "size-8 text-sm" }: { path: string | null | undefined; name: string; className?: string }) {
  const src = useAvatar(path);
  return <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-current/30 font-semibold ${className}`}>
    {src ? <img src={src} alt={`${name} profile picture`} className="size-full object-cover" /> : name.slice(0, 1).toUpperCase()}
  </span>;
}
