// SPDX-License-Identifier: GPL-3.0-or-later
// Migration chỉ THÊM MỚI, không sửa migration đã phát hành. Thời gian lưu mili-giây UTC.
// Bảng nghiệp vụ: docs/02-dac-ta.md mục 10.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: `
CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','cashier','tailor','storekeeper')),
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  meta_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_time ON audit_log(created_at);
`,
  },
  {
    // Giai đoạn 1: bảng giá mẫu, nhân viên, khách + SỐ ĐO, vải phụ liệu, ĐƠN MAY, công đoạn, hẹn thử, đồng phục, thu chi, tiền công
    name: '0002_tailor_core',
    sql: `
CREATE TABLE services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'tailor' CHECK (kind IN ('tailor','alter')),
  garment_type TEXT NOT NULL DEFAULT 'other',
  group_name TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  stage_rates_json TEXT NOT NULL DEFAULT '{}',
  fabric_meters REAL NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id),
  is_tech INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE staff_salaries (
  staff_id TEXT NOT NULL REFERENCES staff(id),
  from_day TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (staff_id, from_day)
);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_customers_phone ON customers(phone) WHERE phone <> '';

-- Số đo: mỗi lần đo / chỉnh là một phiên bản mới, không sửa không xóa (lịch sử thay đổi)
CREATE TABLE measure_sets (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL CHECK (kind IN ('shirt','pants','dress','aodai','vest')),
  version INTEGER NOT NULL,
  values_json TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  job_id TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (customer_id, kind, version)
);

-- Vải (mét) và phụ liệu: tồn kho và giá vốn bình quân lưu sẵn, mọi thay đổi đi kèm một dòng stock_moves
CREATE TABLE materials (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'fabric' CHECK (kind IN ('fabric','notion')),
  color TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'm',
  price INTEGER NOT NULL DEFAULT 0,
  cost INTEGER NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_materials_sku ON materials(sku);

-- Đơn may: may đo, sửa nhanh hoặc đồng phục của một khách
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('tailor','alter','uniform')),
  status TEXT NOT NULL CHECK (status IN ('received','sewing','fitting','altering','qc','ready','delivered','cancelled')),
  status_at INTEGER NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  organization TEXT NOT NULL DEFAULT '',
  request TEXT NOT NULL DEFAULT '',
  intake_note TEXT NOT NULL DEFAULT '',
  promised_at INTEGER,
  discount INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT NOT NULL DEFAULT '',
  extra_round INTEGER NOT NULL DEFAULT 1,
  due INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  delivered_day TEXT,
  delivered_by TEXT,
  receiver_name TEXT NOT NULL DEFAULT '',
  receiver_phone TEXT NOT NULL DEFAULT '',
  ready_at INTEGER,
  cancelled_by TEXT,
  cancelled_at INTEGER,
  cancel_reason TEXT,
  client_key TEXT NOT NULL UNIQUE,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_jobs_status ON jobs(status, created_at);
CREATE INDEX idx_jobs_day ON jobs(day);
CREATE INDEX idx_jobs_delivered ON jobs(delivered_day);
CREATE INDEX idx_jobs_customer ON jobs(customer_id);

-- Dòng đơn: sản phẩm may, hạng mục sửa, vải phụ liệu tiệm, phát sinh
CREATE TABLE job_lines (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  kind TEXT NOT NULL CHECK (kind IN ('garment','alter','material','extra')),
  service_id TEXT REFERENCES services(id),
  material_id TEXT REFERENCES materials(id),
  name TEXT NOT NULL,
  style TEXT NOT NULL DEFAULT '',
  garment_type TEXT NOT NULL DEFAULT 'other',
  qty REAL NOT NULL CHECK (qty > 0),
  price INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'approved' CHECK (state IN ('pending','approved','declined')),
  round INTEGER NOT NULL DEFAULT 1,
  fabric_source TEXT NOT NULL DEFAULT 'none' CHECK (fabric_source IN ('none','customer','shop')),
  fabric_note TEXT NOT NULL DEFAULT '',
  fabric_meters REAL NOT NULL DEFAULT 0,
  for_line_id TEXT REFERENCES job_lines(id),
  measure_set_id TEXT REFERENCES measure_sets(id),
  issued_qty REAL NOT NULL DEFAULT 0 CHECK (issued_qty >= 0),
  cost INTEGER NOT NULL DEFAULT 0,
  discount_share INTEGER NOT NULL DEFAULT 0,
  delivered_qty INTEGER NOT NULL DEFAULT 0,
  decided_by TEXT,
  decided_at INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_job_lines_job ON job_lines(job_id);
CREATE INDEX idx_job_lines_material ON job_lines(material_id);

-- Công đoạn: cắt, may, vắt sổ, đính cúc, là, sửa; giao thợ, tiền công = đơn giá × số lượng khi báo xong
CREATE TABLE job_tasks (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  line_id TEXT NOT NULL REFERENCES job_lines(id),
  stage TEXT NOT NULL CHECK (stage IN ('cut','sew','overlock','button','press','alter')),
  qty INTEGER NOT NULL CHECK (qty > 0),
  rate INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  staff_id TEXT REFERENCES staff(id),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','done')),
  rework INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  done_at INTEGER,
  done_day TEXT,
  done_by TEXT,
  client_key TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_job_tasks_job ON job_tasks(job_id);
CREATE INDEX idx_job_tasks_staff ON job_tasks(staff_id, status);
CREATE INDEX idx_job_tasks_day ON job_tasks(done_day);

-- Hẹn thử: lần 1, lần 2…; kết quả vừa / phải sửa
CREATE TABLE job_fittings (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  no INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  done_at INTEGER,
  result TEXT CHECK (result IN ('ok','alter')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  done_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (job_id, no)
);
CREATE INDEX idx_job_fittings_time ON job_fittings(scheduled_at);

-- Đồng phục: danh sách người mặc và cỡ theo từng dòng sản phẩm
CREATE TABLE job_people (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  line_id TEXT NOT NULL REFERENCES job_lines(id),
  name TEXT NOT NULL,
  size TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER
);
CREATE INDEX idx_job_people_job ON job_people(job_id);

CREATE TABLE stock_moves (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL REFERENCES materials(id),
  kind TEXT NOT NULL CHECK (kind IN ('in','issue','return','adjust')),
  qty REAL NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  job_id TEXT REFERENCES jobs(id),
  line_id TEXT REFERENCES job_lines(id),
  supplier TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_stock_moves_material ON stock_moves(material_id, created_at);
CREATE INDEX idx_stock_moves_job ON stock_moves(job_id);

CREATE TABLE job_payments (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  kind TEXT NOT NULL CHECK (kind IN ('deposit','payment','refund')),
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','card')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  note TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL,
  client_key TEXT UNIQUE,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_job_payments_job ON job_payments(job_id);
CREATE INDEX idx_job_payments_day ON job_payments(day);

-- Lịch sử đơn: chỉ thêm, không sửa, không xóa
CREATE TABLE job_events (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  kind TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT NOT NULL DEFAULT '',
  meta_json TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_job_events_job ON job_events(job_id, created_at);

CREATE TABLE job_photos (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  kind TEXT NOT NULL DEFAULT 'sample',
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_job_photos_job ON job_photos(job_id);

CREATE TABLE cash_entries (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','transfer','card')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  deleted_by TEXT,
  deleted_at INTEGER
);
CREATE INDEX idx_cash_entries_day ON cash_entries(day);

CREATE TABLE cash_counts (
  day TEXT PRIMARY KEY,
  counted INTEGER NOT NULL,
  expected INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE payroll_items (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bonus','penalty','advance','salary')),
  amount INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_payroll_items_day ON payroll_items(day);

CREATE TABLE payroll_periods (
  id TEXT PRIMARY KEY,
  from_day TEXT NOT NULL,
  to_day TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed','reopened')),
  closed_by TEXT,
  closed_at INTEGER NOT NULL,
  reopened_by TEXT,
  reopened_at INTEGER,
  reopen_reason TEXT
);
`,
  },
];
