import { useState } from "react";
import type { SailingTable } from "../../data/cruises";
import type { Language } from "../../data/i18n";
import BuffetSectionPlanner from "./BuffetSectionPlanner";
import TableLayoutTemplates from "./TableLayoutTemplates";

// The Cruise Buffet section layout is set up once here and saved as a template. Any sailing then
// loads that template (sailing editor, "Layout templates"), so sections are not rebuilt per sailing.
export default function SectionLayouts({ language }: { language: Language }) {
  const en = language === "en";
  const t = (th: string, english: string) => (en ? english : th);
  const [tables, setTables] = useState<SailingTable[]>([]);
  // Bumped when a template is loaded, so the section forms start again from its tables.
  const [version, setVersion] = useState(0);
  return (
    <div className="rx-section-layouts">
      <h2>{t("ผังโซน Cruise Buffet", "Cruise Buffet section layouts")}</h2>
      <p>
        {t(
          "จัดโซนและโต๊ะที่นี่ครั้งเดียว แล้วบันทึกเป็นเทมเพลต รอบเรือไหนก็โหลดเทมเพลตไปใช้ได้จาก 'เทมเพลตผังโต๊ะ' ในหน้ารอบเรือ การแก้เทมเพลตไม่กระทบรอบที่โหลดไปแล้ว",
          "Set up the sections and tables once here and save them as a template. Any sailing can load it from \"Layout templates\" in the sailing editor. Editing a template does not change sailings that already loaded it.",
        )}
      </p>
      <TableLayoutTemplates
        standalone
        tables={tables}
        en={en}
        onLoad={(loaded) => {
          setTables(loaded);
          setVersion((v) => v + 1);
        }}
      />
      <BuffetSectionPlanner key={version} tables={tables} en={en} onChange={setTables} />
    </div>
  );
}
