import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function Choice<T extends string>({ label, options, value, change }: {
  label: string; options: Partial<Record<T, string>>; value: T; change: (value: T) => void;
}) {
  return <Field>
    <FieldLabel>{label}</FieldLabel>
    <Select value={value} onValueChange={v => change(v as T)}>
      <SelectTrigger aria-label={label} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.keys(options).map(id => <SelectItem key={id} value={id}>{options[id as T]}</SelectItem>)}</SelectContent>
    </Select>
  </Field>;
}
