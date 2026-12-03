const styles: Record<string, string> = {
  positive: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400",
  negative: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
  neutral: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
};

export default function SentimentBadge({ label }: { label?: string | null }) {
  if (!label || !styles[label]) return null;
  return (
    <span
      className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full capitalize ${styles[label]}`}
    >
      {label}
    </span>
  );
}
