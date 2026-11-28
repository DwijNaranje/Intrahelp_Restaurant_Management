-- ============================================================================
-- INTRAHELP DINE — IDEMPOTENT SEED SCRIPT FOR SPICE GARDEN (PUNE, INDIA)
-- ============================================================================
-- Safe to run multiple times without overwriting existing customized records.
-- Populates:
--   • Spice Garden restaurant_settings (with bcrypt-hashed initial demo PINs)
--   • 5 Kitchen Stations (MAIN, TANDOOR, WOK, BAR, SWEET)
--   • 7 Menu Categories
--   • All 27 Spice Garden Dishes (exact names, descriptions, INR prices, artwork keys)
--   • 8 Tables (T01 – T08)
--   • Default Staff Records (link auth_user_id after creating Auth users)
--   • Onboarding Progress
-- ============================================================================

do $$
declare
  v_rest_id uuid;
  v_st_main uuid;
  v_st_tandoor uuid;
  v_st_chinese uuid;
  v_st_beverages uuid;
  v_st_desserts uuid;
  v_cat_starters uuid;
  v_cat_mains uuid;
  v_cat_biryani uuid;
  v_cat_breads uuid;
  v_cat_chinese uuid;
  v_cat_beverages uuid;
  v_cat_desserts uuid;
begin
  -- 1. Restaurant Settings (Spice Garden)
  insert into public.restaurant_settings (
    slug, name, restaurant_type, tagline, description, address, city,
    phone, whatsapp_number, is_demo_whatsapp, opening_hours, currency,
    logo_monogram, cover_artwork, gst_percent, service_charge_percent,
    payment_mode, occupied_table_policy, waiter_call_cooldown_seconds,
    undo_window_minutes, kitchen_alert_sound_enabled, counter_alert_sound_enabled
  )
  values (
    'spice-garden',
    'Spice Garden',
    'Indian Multi-Cuisine Family Restaurant',
    'Authentic Indian flavours, freshly prepared meals',
    'Authentic Indian flavours, freshly prepared meals and a memorable dining experience in the heart of Pune.',
    'Shop 12, Courtyard Plaza, Baner Road, Pune, Maharashtra 411045',
    'Pune, Maharashtra',
    '+91 20 2729 4100 (Demo)',
    '+91 90000 00001',
    true,
    '11:00 AM – 11:00 PM',
    'INR',
    'SG',
    'hero-spice-garden',
    5.00,
    0.00,
    'pay_after_meal',
    'prompt_join_or_separate',
    90,
    5,
    true,
    true
  )
  on conflict (slug) do nothing;

  select id into v_rest_id from public.restaurant_settings where slug = 'spice-garden';

  -- Kitchen & Counter 6-digit PINs are configured securely by the Owner inside
  -- Admin Dashboard -> Staff Access Management (hashed via pgcrypto bcrypt in public.staff_credentials).
  -- Never store plaintext or hardcoded default PINs in seed scripts.

  -- 2. Kitchen Stations (5 stations)
  insert into public.kitchen_stations (restaurant_id, name, code, description, enabled, sort_order)
  values
    (v_rest_id, 'Main Kitchen', 'MAIN', 'Curries, gravies, biryanis, lentils, and South Indian plates.', true, 1),
    (v_rest_id, 'Tandoor', 'TANDOOR', 'Clay-oven tikkas, kebabs, naans, tandoori rotis, and parathas.', true, 2),
    (v_rest_id, 'Chinese', 'WOK', 'High-flame Indo-Chinese wok starters, noodles, and gravies.', true, 3),
    (v_rest_id, 'Beverages', 'BAR', 'Cold coffee, fresh lime soda, lassi, and chilled coolers.', true, 4),
    (v_rest_id, 'Desserts', 'SWEET', 'Warm Indian mithai, brownies, and ice cream finishes.', true, 5)
  on conflict (restaurant_id, code) do nothing;

  select id into v_st_main from public.kitchen_stations where restaurant_id = v_rest_id and code = 'MAIN';
  select id into v_st_tandoor from public.kitchen_stations where restaurant_id = v_rest_id and code = 'TANDOOR';
  select id into v_st_chinese from public.kitchen_stations where restaurant_id = v_rest_id and code = 'WOK';
  select id into v_st_beverages from public.kitchen_stations where restaurant_id = v_rest_id and code = 'BAR';
  select id into v_st_desserts from public.kitchen_stations where restaurant_id = v_rest_id and code = 'SWEET';

  -- 3. Menu Categories (7 categories)
  insert into public.menu_categories (restaurant_id, seed_code, name, description, sort_order, active)
  values
    (v_rest_id, 'cat_sg_starters', 'Starters', 'Clay-oven tandoori kebabs and crisp appetizers served hot with house chutneys.', 1, true),
    (v_rest_id, 'cat_sg_mains', 'Main Course', 'Slow-simmered Indian curries, rich gravies, and signature regional plates.', 2, true),
    (v_rest_id, 'cat_sg_biryani', 'Biryani', 'Aged long-grain basmati rice sealed and dum-cooked with saffron and whole spices.', 3, true),
    (v_rest_id, 'cat_sg_breads', 'Indian Breads', 'Hand-stretched naans, rotis, and flaky parathas baked fresh in our charcoal tandoor.', 4, true),
    (v_rest_id, 'cat_sg_chinese', 'Chinese', 'High-flame Indo-Chinese wok classics tossed with fresh vegetables and aromatics.', 5, true),
    (v_rest_id, 'cat_sg_beverages', 'Beverages', 'Chilled coolers, house cold coffee, and traditional refreshments.', 6, true),
    (v_rest_id, 'cat_sg_desserts', 'Desserts', 'Warm Indian mithai and indulgent café-style sweet finishes.', 7, true)
  on conflict (restaurant_id, seed_code) where seed_code is not null do nothing;

  select id into v_cat_starters from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_starters';
  select id into v_cat_mains from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_mains';
  select id into v_cat_biryani from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_biryani';
  select id into v_cat_breads from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_breads';
  select id into v_cat_chinese from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_chinese';
  select id into v_cat_beverages from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_beverages';
  select id into v_cat_desserts from public.menu_categories where restaurant_id = v_rest_id and seed_code = 'cat_sg_desserts';

  -- 4. All 27 Spice Garden Menu Items
  insert into public.menu_items (
    restaurant_id, category_id, kitchen_station_id, seed_code, name, description,
    price_inr, dietary, available, featured, popular, artwork_key, spice_level, serving_note
  )
  values
    -- Starters
    (v_rest_id, v_cat_starters, v_st_tandoor, 'dish_sg_paneer_tikka', 'Paneer Tikka',
      'Cottage cheese cubes marinated in hung curd, Kashmiri chilli, and roasted ajwain, charred over charcoal with bell peppers and onions.',
      295, 'veg', true, true, true, 'paneer-tikka', 'Medium', '6 pieces · Mint chutney'),
    (v_rest_id, v_cat_starters, v_st_chinese, 'dish_sg_veg_manchurian', 'Veg Manchurian',
      'Crisp golden vegetable dumplings wok-tossed in a savoury soy, burnt garlic, ginger, and spring onion glaze.',
      245, 'veg', true, false, true, 'veg-manchurian', 'Medium', 'Dry starter · Serves 2'),
    (v_rest_id, v_cat_starters, v_st_tandoor, 'dish_sg_chicken_tikka', 'Chicken Tikka',
      'Boneless chicken thighs steeped overnight in spiced yogurt and ginger-garlic marinade, roasted smoky in the clay tandoor.',
      345, 'non-veg', true, true, true, 'chicken-tikka', 'Medium', '6 pieces · Mint chutney'),
    (v_rest_id, v_cat_starters, v_st_main, 'dish_sg_hara_bhara', 'Hara Bhara Kabab',
      'Pan-seared spinach, green peas, and roasted chana patties studded with toasted cashew halves.',
      230, 'veg', true, false, false, 'hara-bhara', 'Mild', '6 patties'),
    (v_rest_id, v_cat_starters, v_st_tandoor, 'dish_sg_tandoori_prawns', 'Tandoori Ajwaini Prawns',
      'Jumbo coastal prawns finished with carom seeds, yellow chilli, and lemon butter on skewers.',
      460, 'non-veg', false, false, false, 'tandoori-prawns', 'Medium', 'Seasonal catch · 5 pieces'),

    -- Main Course
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_butter_chicken', 'Butter Chicken',
      'Tandoor-roasted chicken tikka simmered in our velvety slow-cooked plum tomato, cashew, butter, and kasuri methi makhani gravy.',
      395, 'non-veg', true, true, true, 'butter-chicken', 'Mild', 'Boneless · Serves 2'),
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_paneer_butter_masala', 'Paneer Butter Masala',
      'Soft malai paneer cubes folded into a rich, mildly spiced tomato-butter gravy finished with fresh cream and roasted fenugreek.',
      320, 'veg', true, true, true, 'paneer-masala', 'Mild', 'Serves 2'),
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_dal_tadka', 'Dal Tadka',
      'Yellow toor and moong lentils simmered with turmeric and finished with a sizzling cow-ghee tempering of cumin, garlic, and whole red chillies.',
      210, 'veg', true, false, true, 'dal-tadka', 'Mild', 'Serves 2'),
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_kadhai_paneer', 'Kadhai Paneer',
      'Cottage cheese and crunchy bell peppers tossed in a coarsely pounded coriander-peppercorn tomato masala.',
      310, 'veg', true, false, false, 'kadhai-paneer', 'Rich', 'Serves 2'),
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_palak_paneer', 'Lasooni Palak Paneer',
      'Blanched baby spinach puree tempered with browned garlic and cumin, paired with tender cubes of fresh paneer.',
      295, 'veg', true, false, false, 'palak-paneer', 'Mild', 'Serves 2'),
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_mutton_rogan_josh', 'Mutton Rogan Josh',
      'Tender bone-in mutton slow-braised in aromatic caramelized onions, Kashmiri chillies, fennel, and whole garam masala.',
      475, 'non-veg', true, false, false, 'mutton-curry', 'Rich', 'Serves 2'),
    (v_rest_id, v_cat_mains, v_st_main, 'dish_sg_masala_dosa', 'Masala Dosa',
      'Crisp fermented rice-and-lentil crepe brushed with ghee, filled with spiced potato bhaji and served with sambar and fresh coconut chutney.',
      185, 'veg', true, false, true, 'masala-dosa', 'Mild', 'Served with sambar & 2 chutneys'),

    -- Biryani
    (v_rest_id, v_cat_biryani, v_st_main, 'dish_sg_veg_biryani', 'Veg Biryani',
      'Garden vegetables, paneer cubes, and fragrant aged basmati rice layered with saffron milk, mint, and caramelized onions.',
      265, 'veg', true, false, false, 'veg-biryani', 'Medium', 'Served with burhani raita'),
    (v_rest_id, v_cat_biryani, v_st_main, 'dish_sg_chicken_biryani', 'Chicken Dum Biryani',
      'Slow-sealed Hyderabadi-style dum biryani layered with marinated chicken, saffron basmati rice, crispy birista, and fresh pudina.',
      350, 'non-veg', true, true, true, 'chicken-biryani', 'Medium', 'Handi portion · With raita & salan'),
    (v_rest_id, v_cat_biryani, v_st_main, 'dish_sg_mutton_biryani', 'Mutton Biryani',
      'Succulent slow-cooked mutton layered with saffron-infused long-grain basmati rice and fragrant whole spices in a sealed clay handi.',
      440, 'non-veg', true, true, false, 'mutton-biryani', 'Rich', 'Handi portion · With raita & salan'),

    -- Indian Breads
    (v_rest_id, v_cat_breads, v_st_tandoor, 'dish_sg_butter_naan', 'Butter Naan',
      'Soft, blistered leavened flatbread baked on the hot clay walls of our tandoor and generously brushed with salted butter.',
      65, 'veg', true, false, true, 'butter-naan', 'None', '1 piece · Cut into halves'),
    (v_rest_id, v_cat_breads, v_st_tandoor, 'dish_sg_garlic_naan', 'Garlic Naan',
      'Hand-stretched tandoori naan topped with freshly minced roasted garlic, chopped green coriander, and warm melted butter.',
      85, 'veg', true, false, true, 'garlic-naan', 'None', '1 piece · Cut into halves'),
    (v_rest_id, v_cat_breads, v_st_tandoor, 'dish_sg_tandoori_roti', 'Tandoori Roti',
      'Wholesome whole-wheat flatbread roasted crisp in the charcoal tandoor. Light, smoky, and ideal with rich gravies.',
      40, 'veg', true, false, false, 'tandoori-roti', 'None', '1 piece · Whole wheat'),
    (v_rest_id, v_cat_breads, v_st_tandoor, 'dish_sg_lachha_paratha', 'Lachha Paratha',
      'Multi-layered whole-wheat flaky paratha folded with ghee and baked crisp until golden.',
      75, 'veg', true, false, false, 'lachha-paratha', 'None', '1 piece · Flaky layered'),

    -- Chinese
    (v_rest_id, v_cat_chinese, v_st_chinese, 'dish_sg_hakka_noodles', 'Hakka Noodles',
      'Springy noodles stir-fried on high flame with julienned bell peppers, crunchy cabbage, carrots, spring onions, and light soy.',
      235, 'veg', true, false, true, 'hakka-noodles', 'Medium', 'Wok portion · Serves 2'),
    (v_rest_id, v_cat_chinese, v_st_chinese, 'dish_sg_manchurian_gravy', 'Veg Manchurian Gravy',
      'Golden vegetable dumplings simmered in a rich, glossy Indo-Chinese garlic-coriander soy sauce — pairs cleanly with Hakka Noodles.',
      255, 'veg', true, false, false, 'veg-manchurian-gravy', 'Medium', 'Serves 2'),
    (v_rest_id, v_cat_chinese, v_st_chinese, 'dish_sg_chilli_chicken', 'Chilli Chicken Dry',
      'Crisp wok-tossed boneless chicken cubes glazed with green chillies, diced capsicum, garlic, and dark soy reduction.',
      325, 'non-veg', true, false, false, 'chilli-chicken', 'Rich', 'Serves 2'),

    -- Beverages
    (v_rest_id, v_cat_beverages, v_st_beverages, 'dish_sg_cold_coffee', 'Cold Coffee',
      'Thick, café-style chilled Arabica coffee whipped smooth with cold milk, vanilla ice cream, and a dark chocolate drizzle.',
      145, 'veg', true, false, true, 'cold-coffee', 'None', '300 ml chilled glass'),
    (v_rest_id, v_cat_beverages, v_st_beverages, 'dish_sg_fresh_lime_soda', 'Fresh Lime Soda',
      'Hand-squeezed Kagzi lime over chilled sparkling soda with a pinch of roasted jeera and black salt (sweet, salted, or mixed).',
      95, 'veg', true, false, false, 'lime-soda', 'None', '300 ml · Mention preference in notes'),
    (v_rest_id, v_cat_beverages, v_st_beverages, 'dish_sg_mango_lassi', 'Alphonso Mango Lassi',
      'Thick churned curd blended with Ratnagiri Alphonso mango pulp, green cardamom, and slivered pistachios.',
      135, 'veg', false, false, false, 'mango-lassi', 'None', 'Seasonal · Currently unavailable'),

    -- Desserts
    (v_rest_id, v_cat_desserts, v_st_desserts, 'dish_sg_gulab_jamun', 'Gulab Jamun',
      'Soft khoya dumplings golden-fried and soaked warm in fragrant cardamom and rose-water syrup, topped with pistachio slivers.',
      120, 'veg', true, false, true, 'gulab-jamun', 'None', '2 warm pieces'),
    (v_rest_id, v_cat_desserts, v_st_desserts, 'dish_sg_brownie_icecream', 'Brownie with Ice Cream',
      'Warm dark-chocolate walnut fudge brownie crowned with a generous scoop of Madagascar vanilla bean ice cream and hot chocolate sauce.',
      195, 'veg', true, false, true, 'brownie-icecream', 'None', 'Served warm')
  on conflict (restaurant_id, seed_code) where seed_code is not null do nothing;

  -- 5. Tables (T01 – T08)
  insert into public.tables (restaurant_id, table_code, display_name, capacity, section, active)
  values
    (v_rest_id, 'T01', 'Table 01', 4, 'Main Dining', true),
    (v_rest_id, 'T02', 'Table 02', 4, 'Main Dining', true),
    (v_rest_id, 'T03', 'Table 03', 2, 'Window Booth', true),
    (v_rest_id, 'T04', 'Table 04', 6, 'Family Lounge', true),
    (v_rest_id, 'T05', 'Table 05', 4, 'Main Dining', true),
    (v_rest_id, 'T06', 'Table 06', 4, 'Courtyard', true),
    (v_rest_id, 'T07', 'Table 07', 6, 'Courtyard', true),
    (v_rest_id, 'T08', 'Table 08', 8, 'Private Dining', true)
  on conflict (restaurant_id, table_code) do nothing;

  -- 6. Default Staff Directory (Link auth_user_id after creating Owner in Supabase Auth)
  if not exists (select 1 from public.staff where restaurant_id = v_rest_id) then
    insert into public.staff (restaurant_id, full_name, email, role, assigned_station_id, active)
    values
      (v_rest_id, 'Vikram Kulkarni', 'owner@spicegarden.demo', 'owner', null, true),
      (v_rest_id, 'Chef Rajesh Pawar', null, 'kitchen', v_st_main, true),
      (v_rest_id, 'Chef Imran Shaikh', null, 'kitchen', v_st_tandoor, true),
      (v_rest_id, 'Sneha Patil', null, 'counter', null, true);
  end if;

  -- 7. Onboarding Progress
  insert into public.onboarding_progress (restaurant_id, completed_steps, dismissed)
  values (v_rest_id, array['restaurant_details', 'menu_photos'], false)
  on conflict (restaurant_id) do nothing;
end $$;
