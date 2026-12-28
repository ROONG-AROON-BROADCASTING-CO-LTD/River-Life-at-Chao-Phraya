#!/usr/bin/env bash
# Adds placeholder menu library entries (paid food, wine, dessert) to the LOCAL
# development database so the admin and customer menus have something to show.
# Pictures are existing photos shipped in apps/web/public/images. Safe to re-run:
# entries that already exist are left alone. Replace or archive them before launch.
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  --help|-h) sed -n '2,5p' "$0"; exit 0 ;;
esac

docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN;
INSERT INTO menu_categories(id,name_th,name_en,sort_order,created_by)
SELECT 'dessert','ของหวาน','Dessert',100,'placeholder-seed'
WHERE NOT EXISTS (SELECT 1 FROM menu_categories WHERE id='dessert' OR lower(btrim(name_en))='dessert' OR lower(btrim(name_th))='ของหวาน');

WITH seed(name,description,category,image,price) AS (VALUES
 ('Grilled river prawns & mussels (กุ้งแม่น้ำเผา หอยแมลงภู่)','Placeholder: river prawns and green mussels on a lettuce bed. Replace before launch.','food','/images/food-gallery/food-03-retouched.webp',89000),
 ('Salmon sashimi platter (ซาชิมิแซลมอน)','Placeholder: hand-cut salmon rose with wasabi. Replace before launch.','food','/images/food-gallery/food-04-retouched.webp',59000),
 ('Crispy egg and seafood omelette (ไข่ทอดกรอบทะเล)','Placeholder: crispy egg omelette with bean sprouts and herbs. Replace before launch.','food','/images/food-gallery/food-02-retouched.webp',32000),
 ('Green curry with rice noodles (แกงเขียวหวานขนมจีน)','Placeholder: Thai green curry served with fresh rice noodles. Replace before launch.','food','/images/food-gallery/food-05-retouched.webp',38000),
 ('House red wine, glass (ไวน์แดง แก้ว)','Placeholder: one glass of house red. Replace before launch.','wine','/images/booking/wine-preview.png',25000),
 ('House white wine, glass (ไวน์ขาว แก้ว)','Placeholder: one glass of house white. Replace before launch.','wine','/images/booking/wine-preview.png',25000),
 ('Red wine, bottle (ไวน์แดง ขวด)','Placeholder: one bottle of red for the table. Replace before launch.','wine','/images/booking/wine-preview.png',140000),
 ('Sparkling wine, bottle (สปาร์กลิงไวน์ ขวด)','Placeholder: one bottle of sparkling wine. Replace before launch.','wine','/images/booking/wine-preview.png',180000),
 ('Mini cake platter (เค้กชิ้นเล็กรวม)','Placeholder: assorted mini cakes to share. Replace before launch.','dessert','/images/food-gallery/food-09-retouched.webp',45000)
)
INSERT INTO menu_items(id,name,description,category,image,default_price,created_by)
SELECT substr(md5(random()::text || seed.name),1,32),seed.name,seed.description,seed.category,seed.image,seed.price,'placeholder-seed'
FROM seed
WHERE EXISTS (SELECT 1 FROM menu_categories c WHERE c.id=seed.category AND NOT c.archived)
  AND NOT EXISTS (SELECT 1 FROM menu_items m WHERE m.category=seed.category AND lower(btrim(m.name))=lower(btrim(seed.name)) AND NOT m.archived);
COMMIT;
SELECT category, count(*) AS items FROM menu_items WHERE NOT archived GROUP BY category ORDER BY category;
SQL
