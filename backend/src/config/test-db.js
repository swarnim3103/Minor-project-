
const path = require('path');
require('dotenv').config({
    path: path.resolve(__dirname, '../../.env')
});

const mysql = require('mysql2/promise');

async function testDatabase() {
    let connection;

    try {
        console.log("Connecting to database...");

        console.log("Host:", process.env.DB_HOST);
        console.log("Port:", process.env.DB_PORT);
        console.log("Database:", process.env.DB_NAME);

        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT),
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,

            ssl: process.env.TIDB_ENABLE_SSL === 'true'
                ? { minVersion: 'TLSv1.2' }
                : undefined,

            connectTimeout: 15000
        });

        console.log("\nDatabase connected successfully!");

        const [rows] = await connection.query(
            'SELECT VERSION() AS version, DATABASE() AS database_name'
        );

        console.log("Database details:", rows[0]);

        const [tables] = await connection.query(
            'SHOW TABLES'
        );

        console.log("\nAvailable tables:");

        tables.forEach(table => {
            console.log(Object.values(table)[0]);
        });

        console.log("\nDatabase test completed successfully!");

    } catch (error) {
        console.error("\nDatabase connection failed!");
        console.error("Error code:", error.code);
        console.error("Error message:", error.message);
        console.error("Full error:", error);

    } finally {
        if (connection) {
            await connection.end();
            console.log("\nDatabase connection closed.");
        }
    }
}

testDatabase();
