CREATE TABLE IF NOT EXISTS users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  auth_version INT UNSIGNED NOT NULL DEFAULT 0,
  role ENUM('USER','ADMIN') NOT NULL DEFAULT 'USER'
);
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  user_id INT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS categories (
  category_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  type ENUM('INCOME','EXPENSE') NOT NULL,
  keywords VARCHAR(500) NOT NULL DEFAULT '',
  UNIQUE (name, type)
);
CREATE TABLE IF NOT EXISTS transactions (
  txn_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category_id INT NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  txn_date DATE NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(category_id),
  INDEX idx_user_date (user_id, txn_date)
);
CREATE TABLE IF NOT EXISTS budgets (
  budget_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category_id INT NOT NULL,
  month CHAR(7) NOT NULL,
  limit_amt DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(category_id),
  UNIQUE (user_id, category_id, month)
);
CREATE TABLE IF NOT EXISTS alerts (
  alert_id INT AUTO_INCREMENT PRIMARY KEY,
  budget_id INT NOT NULL,
  level ENUM('WARNING','EXCEEDED') NOT NULL,
  status ENUM('SENT','READ') NOT NULL DEFAULT 'SENT',
  sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (budget_id) REFERENCES budgets(budget_id) ON DELETE CASCADE,
  UNIQUE (budget_id, level)
);
CREATE TABLE IF NOT EXISTS user_settings (
  user_id INT PRIMARY KEY,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  date_format ENUM('DMY','MDY','YMD') NOT NULL DEFAULT 'DMY',
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS recurring_transactions (
  recurrence_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category_id INT NOT NULL,
  type ENUM('INCOME','EXPENSE') NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  frequency ENUM('WEEKLY','MONTHLY') NOT NULL,
  next_date DATE NOT NULL,
  day_of_month TINYINT UNSIGNED NOT NULL DEFAULT 1,
  end_date DATE NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(category_id),
  INDEX idx_recurring_due (user_id, active, next_date)
);
