import { cn } from "@/lib/utils";

/** Someone a recovery caller may need to ring about a customer. */
export interface ContactPerson {
  name: string;
  phone: string | null;
}
export interface CustomerContactsData {
  agent: ContactPerson | null;
  clusterLeader: ContactPerson | null;
  guarantor: ContactPerson | null;
}

/** Many agent records hold "0" or a blank instead of a number. */
const dialable = (phone: string | null) => !!phone && phone.replace(/\D/g, "").length >= 9;

/** The customer's agent, that agent's cluster leader and the guarantor, each with a number to tap. */
export default function CustomerContacts({ contacts, stacked = false, className }: { contacts?: CustomerContactsData | null; stacked?: boolean; className?: string }) {
  if (!contacts) return null;
  const people = ([
    ["Agent", contacts.agent],
    ["Cluster leader", contacts.clusterLeader],
    ["Guarantor", contacts.guarantor],
  ] as const).filter(([, p]) => p) as Array<readonly [string, ContactPerson]>;
  if (!people.length) return null;
  return (
    <div className={cn(stacked ? "space-y-0.5" : "flex flex-wrap gap-x-3 gap-y-0.5", "text-[11px] text-gray-500", className)}>
      {people.map(([label, p]) => (
        <p key={label}>
          {label}: <span className="text-gray-700">{p.name}</span>
          {dialable(p.phone) ? (
            <>
              {" · "}
              <a href={`tel:${p.phone}`} className="font-medium text-indigo-600 hover:underline">
                {p.phone}
              </a>
            </>
          ) : (
            <span className="text-gray-400"> · no number</span>
          )}
        </p>
      ))}
    </div>
  );
}
