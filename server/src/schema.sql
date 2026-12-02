CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operations','sales','installation','accounts')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT,
  customer_type TEXT,
  contact_person TEXT, phone TEXT, email TEXT, address TEXT,
  payment_terms JSONB NOT NULL DEFAULT '[]',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vendors (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  contact_person TEXT, phone TEXT, email TEXT, address TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quotations (
  id SERIAL PRIMARY KEY,
  number TEXT UNIQUE,
  customer_id INT REFERENCES customers(id),
  title TEXT NOT NULL,
  description TEXT,
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Draft',
  revision_no INT NOT NULL DEFAULT 0,
  creator_id INT REFERENCES users(id),
  sales_manager_id INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quotation_history (
  id SERIAL PRIMARY KEY,
  quotation_id INT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  revision_no INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  amount NUMERIC(14,2),
  title TEXT,
  description TEXT,
  remarks TEXT,
  user_id INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  order_no TEXT UNIQUE,
  quotation_id INT REFERENCES quotations(id),
  customer_id INT REFERENCES customers(id),
  sales_manager_id INT REFERENCES users(id),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'Order Awarded',
  site_name TEXT, site_address TEXT, site_layout TEXT, site_dimensions TEXT,
  site_visit_required BOOLEAN NOT NULL DEFAULT FALSE, technical_details TEXT,
  drawing_status TEXT NOT NULL DEFAULT 'Pending Details',
  drawing_submitted_at TIMESTAMPTZ, drawing_approved_at TIMESTAMPTZ, drawing_remarks TEXT,
  factory_name TEXT, production_code TEXT, production_start DATE,
  expected_completion DATE, actual_completion DATE, estimated_days INT,
  production_status TEXT NOT NULL DEFAULT 'Not Started', production_remarks TEXT,
  warehouse_name TEXT, stock_available BOOLEAN, additional_stock_required TEXT,
  stock_arrival_date DATE, material_ready_date DATE, expected_dispatch_date DATE,
  actual_dispatch_date DATE, vehicle_details TEXT,
  dispatch_status TEXT NOT NULL DEFAULT 'Not Ready', delivery_status TEXT NOT NULL DEFAULT 'Pending',
  delivery_date DATE, dispatch_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_payment_terms (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  percent NUMERIC(5,2) NOT NULL,
  due_stage TEXT NOT NULL DEFAULT 'before_dispatch'
    CHECK (due_stage IN ('advance','before_dispatch','after_installation','other')),
  sort INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS installations (
  id SERIAL PRIMARY KEY,
  order_id INT REFERENCES orders(id),
  brand TEXT NOT NULL,
  site_name TEXT NOT NULL,
  site_location TEXT,
  pm_name TEXT, pm_contact TEXT, incharge_name TEXT, incharge_contact TEXT,
  store_opening_date DATE,
  survey_details TEXT, survey_method TEXT, po_received_date DATE,
  drawing_approval_status TEXT, dispatch_date DATE, delivery_date DATE,
  panel_delivery_status TEXT, outdoor_location TEXT, power_availability TEXT,
  assigned_team TEXT, installation_date DATE, expected_completion DATE,
  vendor_id INT REFERENCES vendors(id),
  work_scope TEXT, material_scope TEXT, remarks TEXT,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','In Process','Complete','On Hold')),
  hold_reason TEXT,
  completion_remarks TEXT, extra_piping_details TEXT,
  completed_at TIMESTAMPTZ, submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS installation_history (
  id SERIAL PRIMARY KEY,
  installation_id INT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  remarks TEXT,
  user_id INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('supply','service')),
  invoice_no TEXT NOT NULL,
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  order_id INT REFERENCES orders(id),
  installation_id INT REFERENCES installations(id),
  customer_name TEXT, site_name TEXT, brand TEXT,
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Unpaid','Partially Paid','Paid')),
  payment_received_date DATE,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL DEFAULT 'supply' CHECK (kind IN ('supply','service')),
  term_id INT REFERENCES order_payment_terms(id) ON DELETE SET NULL,
  invoice_id INT REFERENCES invoices(id) ON DELETE SET NULL,
  amount NUMERIC(14,2) NOT NULL,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reference TEXT, notes TEXT,
  recorded_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vendor_bills (
  id SERIAL PRIMARY KEY,
  vendor_id INT NOT NULL REFERENCES vendors(id),
  invoice_no TEXT NOT NULL,
  installation_id INT REFERENCES installations(id),
  bill_receive_date DATE,
  bill_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  approved_by TEXT, approved_by_2 TEXT,
  submission_date DATE,
  payment_status TEXT NOT NULL DEFAULT 'Pending Approval'
    CHECK (payment_status IN ('Pending Approval','Approved','Submitted','Paid','Unpaid')),
  payment_release_date DATE,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  id SERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id INT NOT NULL,
  doc_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT, size INT,
  uploaded_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_entity ON documents(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_log (
  id SERIAL PRIMARY KEY,
  event TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT,
  attachments TEXT,
  status TEXT NOT NULL DEFAULT 'logged',
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
