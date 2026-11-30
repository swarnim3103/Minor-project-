
const fs = require("fs");
const path = require("path");
const csv = require("csv-parser");
const db = require("./src/config/db");

const csvPath = path.join(
  __dirname,
  "src",
  "data",
  "Medicine_Details.csv"
);

async function importMedicines() {
  try {
    // Check whether the catalogue table already contains data.
    const [existing] = await db.query(
      "SELECT COUNT(*) AS total FROM medicine_catalogue_v2"
    );

    if (Number(existing[0].total) > 0) {
      throw new Error(
        "Catalogue already contains data. Import cancelled to prevent duplicates."
      );
    }

    const batch = [];
    const BATCH_SIZE = 500;
    let imported = 0;

    const insertSQL = `
      INSERT INTO medicine_catalogue_v2 (
        medicine_name,
        composition,
        uses,
        side_effects,
        image_url,
        manufacturer,
        excellent_review,
        average_review,
        poor_review
      ) VALUES ?
    `;

    async function insertBatch() {
      if (batch.length === 0) return;

      const records = batch.splice(0, batch.length);

      await db.query(insertSQL, [records]);

      imported += records.length;

      console.log(`Imported ${imported} medicines`);
    }

    const stream = fs
      .createReadStream(csvPath)
      .pipe(csv());

    for await (const row of stream) {
      const record = [
        row["Medicine Name"]?.trim(),
        row["Composition"] || null,
        row["Uses"] || null,
        row["Side_effects"] || null,
        row["Image URL"] || null,
        row["Manufacturer"] || null,
        Number(row["Excellent Review %"]),
        Number(row["Average Review %"]),
        Number(row["Poor Review %"])
      ];

      if (!record[0]) {
        throw new Error("A CSV record has no medicine name.");
      }

      batch.push(record);

      if (batch.length >= BATCH_SIZE) {
        await insertBatch();
      }
    }

    await insertBatch();

    console.log("--------------------------------");
    console.log("Medicine catalogue import completed!");
    console.log("Total records imported:", imported);
    console.log("--------------------------------");

  } catch (error) {
    console.error("Medicine import failed:", error);
  } finally {
    await db.end();
  }
}

importMedicines();
