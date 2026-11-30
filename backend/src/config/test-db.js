require("dotenv").config();

const db = require("./db");

async function testConnection() {
    try {
        const [rows] = await db.query(
            "SELECT NOW() AS db_time"
        );

        console.log("✅ TiDB connection successful!");
        console.log(rows);

    } catch (error) {
        console.error("❌ Database connection failed:");
        console.error(error);

    } finally {
        await db.end();
    }
}

testConnection();