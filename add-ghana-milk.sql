-- Adds Lotte Ghana Milk Chocolate (red box, 26 pieces, 119g) to the live shop.
-- Run only after images/products/lotte-ghana-milk-front.jpg is on main (GitHub Pages)
-- and the price (PRICE_SGD below) has been set.
begin;
insert into products (id, name, category, price_sgd, pack, model, texture, reference, active, sort) values (
  'lotte-ghana-milk',
  'Lotte Ghana Milk Chocolate',
  'Chocolate',
  PRICE_SGD,
  '1 box, 26 pieces, 119g',
  '{"type":"box","shape":"box","color":14682644,"width":0.46,"height":0.38,"depth":0.07}',
  '{"type":"image","fit":"cover","scale":1,"image_url":"https://tankan7-max.github.io/ka-shop/images/products/lotte-ghana-milk-front.jpg","source_url":"https://www.lotte.co.jp/products/brand/ghana/products/4.html","description":"Lotte Ghana Milk Excellent box front, flattened from Lotte Japan''s own product picture"}',
  '{"note":"Ghana Milk Excellent 119g (26 pieces) per Lotte Japan. Sold in Singapore by Don Don Donki on Shopee as Ghana Chocolate 26P (Milk).","source_url":"https://www.lotte.co.jp/products/catalogue/choco/01/detail02.html"}',
  true,
  30
);
commit;
