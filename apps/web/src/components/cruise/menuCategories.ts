import { useEffect, useState } from "react";
import { api } from "../../data/api";

// Shape shared by the public list and the admin manager.
export type MenuCategory = {
  id: string;
  name_th: string;
  name_en: string;
  archived: boolean;
  builtin?: boolean;
  sort_order?: number;
  items?: number;
};

// Used until the server answers, and when it cannot be reached, so the pickers
// always offer the two original categories.
export const builtinCategories: MenuCategory[] = [
  {
    id: "food",
    name_th: "อาหาร",
    name_en: "Food",
    archived: false,
    builtin: true,
  },
  {
    id: "wine",
    name_th: "ไวน์",
    name_en: "Wine",
    archived: false,
    builtin: true,
  },
];

export const categoryName = (
  categories: MenuCategory[],
  id: string,
  english: boolean,
) => {
  const found = categories.find((c) => c.id === id);
  if (!found) return id;
  return english ? found.name_en : found.name_th;
};

let cached: Promise<MenuCategory[]> | null = null;
// Customer pages read this list. It includes archived categories so extras that
// are already on a sailing still get a heading.
export function usePublicMenuCategories(): MenuCategory[] {
  const [list, setList] = useState<MenuCategory[]>(builtinCategories);
  useEffect(() => {
    let live = true;
    cached ??= api<MenuCategory[]>("/cruise-menu-categories").catch(() => {
      cached = null;
      return builtinCategories;
    });
    void cached.then((value) => {
      if (live && value.length) setList(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return list;
}
