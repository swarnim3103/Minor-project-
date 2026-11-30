const pool = require('../config/db');

async function getUserContext(userId) {
  const [[user]] = await pool.query(
    'SELECT name FROM users WHERE id = ?', [userId]
  );

  // Only medicines still active (no end date, or end date not passed)
  const [meds] = await pool.query(
    `SELECT name, dosage, frequency, instructions, start_date, end_date
     FROM medicines
     WHERE user_id = ? AND (end_date IS NULL OR end_date >= CURDATE())
     ORDER BY start_date DESC LIMIT 30`,
    [userId]
  );

  const [rx] = await pool.query(
    `SELECT doctor_name, prescription_date, ai_summary
     FROM prescriptions
     WHERE user_id = ? AND ai_summary_status = 'completed'
     ORDER BY prescription_date DESC LIMIT 5`,
    [userId]
  );

  const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '-');

  const medTable = meds.length
    ? '| Medicine | Dosage | Frequency | Instructions | Start | End |\n|---|---|---|---|---|---|\n' +
      meds.map(m =>
        `| ${m.name} | ${m.dosage || '-'} | ${m.frequency || '-'} | ${m.instructions || '-'} | ${fmt(m.start_date)} | ${fmt(m.end_date)} |`
      ).join('\n')
    : 'No active medicines on file.';


const rxText = rx.length
  ? rx.map((r, index) => {
      let summary = {};

      try {
        summary = typeof r.ai_summary === "string"
          ? JSON.parse(r.ai_summary)
          : r.ai_summary || {};
      } catch (error) {
        console.error("Prescription summary parsing failed:", error.message);
      }

      const medications = Array.isArray(summary.medications)
        ? summary.medications.map(m => `
          Medicine: ${m.name || "Not recorded"}
          Dosage: ${m.dosage || "Not recorded"}
          Frequency: ${m.frequency || "Not recorded"}
          Timing: ${m.timing || "Not recorded"}
          Duration: ${m.duration || "Not recorded"}
          Notes: ${m.notes || "None"}
          Reading confidence: ${m.confidence || "Not recorded"}
        `).join("\n")
        : "No medication details available.";

      const instructions = Array.isArray(summary.other_instructions)
        ? summary.other_instructions.join("\n- ")
        : "";

      return `
PRESCRIPTION ${index + 1}
Doctor: ${r.doctor_name || "Unknown"}
Prescription date: ${fmt(r.prescription_date)}
Legibility: ${summary.legibility || "Not recorded"}

MEDICATIONS:
${medications}

OTHER INSTRUCTIONS:
${instructions || "None"}

Unclear prescription: ${summary.unclear ? "Yes" : "No"}
`;
    }).join("\n-------------------------\n")
  : "No completed prescription summaries on file.";


return {
  name: user?.name || "User",
  medTable,
  rxText,
  medicines: meds,
  prescriptions: rx
};
}

module.exports = { getUserContext };