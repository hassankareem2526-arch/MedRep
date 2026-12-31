# MedRep — مرجع مخطط قاعدة البيانات (Supabase)

هذا المستند يوثّق **كل الجداول، الـ Views، الدوال (RPC)، وحاوية التخزين** التي تعتمد عليها الواجهة الأمامية ([`app.js`](../app.js)) في الإصدار `v0.32`.

> **مهم:** الملف [`migrations/01_database_setup.sql`](migrations/01_database_setup.sql) قديم وغير مكتمل (مثلاً يستخدم `details` وحالات `'open'/'done'` لجدول `tasks` بينما الواجهة تستخدم `description` وحالات `'pending'/'in_progress'/'completed'/'cancelled'`). لتوحيد الترحيلات مستقبلاً، يُنصح بتصدير المخطط الفعلي من مشروع Supabase عبر `supabase db dump --schema public` أو من لوحة Supabase.

## 1. الجداول الأساسية (Tables)

| الجدول | الأعمدة المستخدمة في الواجهة |
| :--- | :--- |
| `organizations` | `id`, `name`, `doctor_limit`, `pharmacy_limit` |
| `profiles` | `id`, `org_id`, `full_name`, `role` (`admin`, `office`, `supervisor`, `team_leader`, `rep`, `warehouse`), `supervisor_id`, `location_id`, `is_active` |
| `provinces` | `id`, `name` |
| `territories` | `id`, `org_id`, `province_id`, `name` |
| `rep_territories` | `org_id`, `rep_id`, `territory_id` |
| `locations` | `id`, `org_id`, `kind` (`warehouse`), `name`, `province_id` |
| `customers` | `id`, `org_id`, `kind` (`doctor`, `pharmacy`, `clinic`, `hospital`), `name`, `phone`, `address`, `territory_id`, `lat`, `lng`, `is_active` |
| `products` | `id`, `org_id`, `code`, `name`, `form`, `unit_price`, `is_active` |
| `batches` | `id`, `product_id`, `batch_no`, `expiry_date` |
| `stock_balance` | `location_id`, `batch_id`, `qty` |
| `shifts` | `id`, `rep_id`, `started_at`, `ended_at`, `start_lat`, `start_lng`, `end_lat`, `end_lng` |
| `location_pings` | `shift_id`, `rep_id`, `lat`, `lng`, `accuracy_m`, `at` |
| `visits` | `id`, `shift_id`, `rep_id`, `customer_id`, `check_in`, `check_out`, `check_in_lat`, `check_in_lng`, `outcome`, `notes` |
| `daily_reports` | `id`, `rep_id`, `report_date`, `sales_summary`, `market_notes`, `competitor_notes` |
| `rep_customers` | `org_id`, `rep_id`, `customer_id`, `category` (`A`/`B`/`C`), `target_visits` |
| `sales_targets` | `rep_id`, `month`, `target_amount` |
| `orders` | `id`, `order_no`, `status` (`new`, `preparing`, `released`, `delivered`, `cancelled`), `total`, `notes`, `created_at`, `rep_id`, `customer_id`, `warehouse_id` |
| `order_items` | `qty`, `bonus_qty`, `discount_pct`, `unit_price`, `line_total`, `products(name)` |
| `order_events` | `id`, `status`, `at`, `actor_id`, `orders(...)` |
| `tasks` | `id`, `title`, `description`, `status` (`pending`, `in_progress`, `completed`, `cancelled`), `created_at`, `assigned_to`, `assigned_by`, `completion_notes` (علاقة `tasks_assigned_to_fkey` مع `profiles`) |
| `product_documents` | `id`, `org_id`, `product_id`, `title`, `description`, `file_path`, `file_size`, `uploaded_by`, `uploaded_at`, `is_active` |

## 2. العروض (Views)

- **`v_team`**: `rep_id`, `full_name`, `supervisor_id`, `provinces`, `on_shift`, `started_at`, `last_seen`, `lat`, `lng`, `visits_today`, `orders_today`, `is_mock`
- **`v_sales_by_rep`**: `rep_id`, `full_name`, `month`, `orders`, `sales`

## 3. الدوال (RPC Functions)

- `set_portfolio_limits(p_doc, p_pharm)`
- `set_rep_target(p_rep, p_month, p_amount)`
- `warehouse_availability()` → تُرجع `warehouse_id`, `warehouse_name`, `product_id`, `available`
- `create_order(p_client, p_customer, p_warehouse, p_items, p_notes)`
- `set_order_status(p_order, p_status)`
- `receive_stock(p_location, p_product, p_batch_no, p_expiry, p_qty)`

## 4. التخزين (Storage)

- حاوية خاصة (Private Bucket) باسم **`product-docs`** للنشرات العلمية بصيغة PDF (الحد الأقصى 10MB في الواجهة).

## 5. قائمة التحقق الأمني (RLS Checklist)

لأن `SUPABASE_KEY` في الواجهة هو مفتاح عام (`publishable/anon`)، يجب التأكد داخل Supabase من التالي:
1. تفعيل **Row Level Security (RLS)** على جميع الجداول أعلاه دون استثناء.
2. عزل كل شركة/مكتب علمي بشرط `org_id = my_org()`.
3. تقييد التعديل والحذف حسب الدور (`admin`, `office`, `supervisor`, `team_leader`, `rep`, `warehouse`).
4. التحقق من أن `warehouse` لا يصل إلا إلى طلبيات ومخزون المذخر المرتبط به (`location_id`).
5. ضبط سياسات حاوية `product-docs` لمنع الوصول لملفات الشركات الأخرى.
