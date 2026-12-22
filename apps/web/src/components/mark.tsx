import { cx } from "./ui";

/** RialFi's mark: one creator handing the word on to the next, the second in Rialo seafoam. */
export function Mark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cx("grid size-7 shrink-0 place-items-center rounded-[8px] bg-ink text-canvas", className)}>
      <svg viewBox="0 0 16 16" className="size-[62%]" fill="currentColor">
        <circle cx="4.2" cy="6.2" r="2" />
        <path d="M.8 13.4a3.4 3.2 0 0 1 6.8 0z" />
        <path d="M6.4 6.2h3.2" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="11.8" cy="6.2" r="2" className="fill-[#a9ddd3] dark:fill-[#23705f]" />
        <path d="M8.4 13.4a3.4 3.2 0 0 1 6.8 0z" className="fill-[#a9ddd3] dark:fill-[#23705f]" />
      </svg>
    </span>
  );
}
