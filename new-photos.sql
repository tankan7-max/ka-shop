-- Run only after images/products/*.jpg are on main (GitHub Pages).
begin;
update products set texture = (texture - 'offset_x' - 'offset_y') || '{"image_url":"https://tankan7-max.github.io/ka-shop/images/products/pringles-sco-front.jpg","source_url":"https://images.kglobalservices.com/www.pringles.com.uk/en_gb/product/product_6598150/prod_img-6598524_prod_img-6598524_05053990138753_a1n1.png","fit":"cover","scale":1}'::jsonb where id = 'pringles-sco';
update products set texture = (texture - 'offset_x' - 'offset_y') || '{"image_url":"https://tankan7-max.github.io/ka-shop/images/products/tong-garden-salted-cashew-front.jpg","source_url":"https://shop.tonggarden.co.th/en/p/salted-cashew-nuts-40g","fit":"cover","scale":1}'::jsonb where id = 'tong-garden-cashew';
update products set texture = (texture - 'offset_x' - 'offset_y') || '{"image_url":"https://tankan7-max.github.io/ka-shop/images/products/yeos-chrysanthemum-packet-front.jpg","source_url":"https://yeos.com.sg/product/chrysanthemum-tea/","fit":"cover","scale":1}'::jsonb where id = 'yeos-chrysanthemum';
commit;
