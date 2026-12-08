export type CalendarTab = "month" | "week" | "repeating";

// Month / Week / Repeating switch shared by the Calendar and Repeating views.
export function CalendarTabs({ active, repeatingCount, onSelect }: { active: CalendarTab; repeatingCount: number; onSelect: (tab: CalendarTab) => void }) {
  const tabs: Array<{ id: CalendarTab; label: string }> = [
    { id: "month", label: "Month" },
    { id: "week", label: "Week" },
    { id: "repeating", label: "Repeating" }
  ];
  return (
    <div className="calendar-tabs" role="tablist" aria-label="Calendar view">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className={active === tab.id ? "active" : ""}
          data-testid={`calendar-tab-${tab.id}`}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
          {tab.id === "repeating" && repeatingCount > 0 && <span className="calendar-tab-count">{repeatingCount}</span>}
        </button>
      ))}
    </div>
  );
}
