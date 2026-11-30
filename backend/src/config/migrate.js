const path = require('path');

require('dotenv').config({
    path: path.resolve(__dirname, '../../.env')
});

const pool = require('./db');
async function migrate() {
  try {
    console.log('Starting database migration...');

    // 1. Users
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        phone_number VARCHAR(20) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        role VARCHAR(50) NOT NULL DEFAULT 'user',

        is_email_verified TINYINT(1) NOT NULL DEFAULT 0,
        is_phone_verified TINYINT(1) NOT NULL DEFAULT 0,

        email_otp VARCHAR(6) DEFAULT NULL,
        email_otp_expiry DATETIME DEFAULT NULL,

        phone_otp VARCHAR(6) DEFAULT NULL,
        phone_otp_expiry DATETIME DEFAULT NULL,

        reset_otp VARCHAR(6) DEFAULT NULL,
        reset_otp_expiry DATETIME DEFAULT NULL,

        profile_picture_url VARCHAR(500) DEFAULT NULL,
profile_picture_public_id VARCHAR(255) DEFAULT NULL
      )
    `);

    console.log('Users table created/checked.');

    // 1.1 Check OTP columns in case users table already existed
    const [userColumns] = await pool.query(`
      SHOW COLUMNS FROM users
    `);

    const existingColumns = userColumns.map((column) => column.Field);

    const columnsToAdd = [
      {
        name: 'phone_number',
        sql: `
          ALTER TABLE users
          ADD COLUMN phone_number VARCHAR(20) DEFAULT NULL
        `
      },
      {
  name: 'profile_picture_url',
  sql: `
    ALTER TABLE users
    ADD COLUMN profile_picture_url VARCHAR(500) DEFAULT NULL
  `
},
{
  name: 'profile_picture_public_id',
  sql: `
    ALTER TABLE users
    ADD COLUMN profile_picture_public_id VARCHAR(255) DEFAULT NULL
  `
},
      {
        name: 'role',
        sql: `
          ALTER TABLE users
          ADD COLUMN role VARCHAR(50) NOT NULL DEFAULT 'user'
        `
      },
      {
        name: 'is_email_verified',
        sql: `
          ALTER TABLE users
          ADD COLUMN is_email_verified TINYINT(1) NOT NULL DEFAULT 0
        `
      },
      {
        name: 'is_phone_verified',
        sql: `
          ALTER TABLE users
          ADD COLUMN is_phone_verified TINYINT(1) NOT NULL DEFAULT 0
        `
      },
      {
        name: 'email_otp',
        sql: `
          ALTER TABLE users
          ADD COLUMN email_otp VARCHAR(6) DEFAULT NULL
        `
      },
      {
        name: 'email_otp_expiry',
        sql: `
          ALTER TABLE users
          ADD COLUMN email_otp_expiry DATETIME DEFAULT NULL
        `
      },
      {
        name: 'phone_otp',
        sql: `
          ALTER TABLE users
          ADD COLUMN phone_otp VARCHAR(6) DEFAULT NULL
        `
      },
      {
        name: 'phone_otp_expiry',
        sql: `
          ALTER TABLE users
          ADD COLUMN phone_otp_expiry DATETIME DEFAULT NULL
        `
      },
      {
        name: 'reset_otp',
        sql: `
          ALTER TABLE users
          ADD COLUMN reset_otp VARCHAR(6) DEFAULT NULL
        `
      },
      {
        name: 'reset_otp_expiry',
        sql: `
          ALTER TABLE users
          ADD COLUMN reset_otp_expiry DATETIME DEFAULT NULL
        `
      }
    ];

    for (const column of columnsToAdd) {
      if (!existingColumns.includes(column.name)) {
        await pool.query(column.sql);
        console.log(`Added missing column: ${column.name}`);
      }
    }

    console.log('Users OTP/authentication columns checked.');

    // 2. Medicines
    await pool.query(`
      CREATE TABLE IF NOT EXISTS medicines (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        name VARCHAR(150) NOT NULL,
        dosage VARCHAR(100),
        frequency VARCHAR(100),
        instructions TEXT,
        start_date DATE,
        end_date DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

        CONSTRAINT fk_medicines_user
          FOREIGN KEY (user_id)
          REFERENCES users(id)
          ON DELETE CASCADE
      )
    `);

    console.log('Medicines table created/checked.');

       // 3. Prescriptions
    await pool.query(`
      CREATE TABLE IF NOT EXISTS prescriptions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        file_url VARCHAR(500),
        doctor_name VARCHAR(150),
        ai_summary TEXT DEFAULT NULL,
        ai_summary_status ENUM('completed', 'failed') DEFAULT NULL,
        prescription_date DATE,
        prescription_type ENUM('online', 'scanned_physical', 'handwritten_scanned') DEFAULT 'scanned_physical',
        original_filename VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

        CONSTRAINT fk_prescriptions_user
          FOREIGN KEY (user_id)
          REFERENCES users(id)
          ON DELETE CASCADE
      )
    `);
       const [prescriptionColumns] = await pool.query(
      'SHOW COLUMNS FROM prescriptions'
    );

        if (!prescriptionColumns.some(c => c.Field === 'summary_edited')) {
      await pool.query(`
        ALTER TABLE prescriptions
        ADD COLUMN summary_edited TINYINT(1) NOT NULL DEFAULT 0
      `);
    }

    console.log('Prescriptions table created/checked.');

    // 4. Reminders
    await pool.query(`
  CREATE TABLE IF NOT EXISTS reminders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    medicine_id INT NOT NULL,
    reminder_time TIME NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    frequency ENUM('daily', 'weekly') NOT NULL DEFAULT 'daily',
    day_of_week TINYINT NULL,
    status ENUM('active', 'inactive') DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE,

    FOREIGN KEY (medicine_id)
      REFERENCES medicines(id)
      ON DELETE CASCADE
  )
`);

console.log('Reminders table created/checked.');

// 5. Medicine catalogue
await pool.query(`
  CREATE TABLE IF NOT EXISTS medicine_catalogue (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE
  )
`);

console.log('Medicine catalogue table created/checked.');

const [reminderColumns] = await pool.query(
  `SHOW COLUMNS FROM reminders`
);

const existingReminderColumns =
  reminderColumns.map((column) => column.Field);

if (!existingReminderColumns.includes("frequency")) {
  await pool.query(`
    ALTER TABLE reminders
    ADD COLUMN frequency ENUM('daily', 'weekly')
    NOT NULL DEFAULT 'daily'
  `);

  console.log("Added reminders.frequency");
}

if (!existingReminderColumns.includes("day_of_week")) {
  await pool.query(`
    ALTER TABLE reminders
    ADD COLUMN day_of_week TINYINT NULL
  `);

  console.log("Added reminders.day_of_week");
}

    console.log('Reminders table created/checked.');

    // 5. Reminder Logs
    await pool.query(`
      CREATE TABLE IF NOT EXISTS reminder_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        reminder_id INT NOT NULL,
        attempt_number INT NOT NULL DEFAULT 1,
        status VARCHAR(30) NOT NULL,
        attempted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        error_message TEXT,

        CONSTRAINT fk_reminder_logs_reminder
          FOREIGN KEY (reminder_id)
          REFERENCES reminders(id)
          ON DELETE CASCADE
      )
    `);

// 6. Chat messages (so history survives reloads)
await pool.query(`
  CREATE TABLE IF NOT EXISTS chat_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    role ENUM('user', 'assistant') NOT NULL,
    content TEXT NOT NULL,
    payload JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_chat_user_time (user_id, id),
    CONSTRAINT fk_chat_user
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )
`);

// if you already created the table without payload:
const [chatCols] = await pool.query('SHOW COLUMNS FROM chat_messages');
if (!chatCols.some(c => c.Field === 'payload')) {
  await pool.query('ALTER TABLE chat_messages ADD COLUMN payload JSON NULL');
}

    console.log('Reminder logs table created/checked.');

    console.log('Database migration completed successfully.');

  } catch (error) {
    console.error("Migration failed!");
    console.error("Error:", error);
    console.error("Message:", error?.message);
    console.error("Code:", error?.code);
    console.error("Stack:", error?.stack);

  } finally {
    await pool.end();
  }
}

migrate();