export function Title({ small = false, as: Tag = "h1" }: { small?: boolean; as?: "h1" | "div" }) {
  return <Tag className={small ? "title title--small" : "title"}>Debatillion</Tag>;
}
