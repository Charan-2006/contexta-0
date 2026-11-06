"use client";

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  accent: "#22D3EE",
  warning: "#F59E0B",
  red: "#EF4444",
};

export default function DepartmentHeatmap() {
  const departments = [
    { name: "Finance & Payroll", risk: 92, incidents: 8, color: C.red },
    { name: "Cloud & DevSecOps", risk: 87, incidents: 12, color: C.warning },
    { name: "Corporate HR/Legal", risk: 76, incidents: 5, color: C.accent },
  ];

  return (
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 8,
        padding: 16,
      }}
    >
      <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono mb-3">
        DEPARTMENT RISK CONCENTRATION
      </h3>
      <div className="space-y-3 font-mono">
        {departments.map((dept, index) => (
          <div key={index} className="flex items-center space-x-2 text-xs">
            <div className="w-28 text-slate-300 font-sans truncate text-xs">
              {dept.name}
            </div>
            <div
              style={{ background: C.surface, borderColor: C.border }}
              className="flex-1 rounded-full h-5 relative overflow-hidden border"
            >
              <div
                className="h-full rounded-full flex items-center justify-end pr-2 transition-all"
                style={{
                  width: `${dept.risk}%`,
                  background: dept.color,
                }}
              >
                <span className="text-[10px] font-bold text-black">{dept.risk}</span>
              </div>
            </div>
            <div className="w-14 text-slate-400 text-right text-[11px]">
              {dept.incidents} inc
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
