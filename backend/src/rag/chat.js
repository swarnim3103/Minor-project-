const { resolveQuery } = require("./query");
const { retrieveMedicines } = require("./retriever");
const { buildMedicalPrompt } = require("./prompt");
const { generateAnswer } = require("./gemini");
const { generateVerification } = require("./groq");
const { verifyAnswers } = require("./consensus");
const { getUserContext } = require("./userContext");
const pool = require("../config/db");

const CONSENSUS_THRESHOLD = Number(
  process.env.CONSENSUS_THRESHOLD || 0.55
);

function isGreeting(message) {
  const greetings = [
    "hi",
    "hello",
    "hey",
    "good morning",
    "good afternoon",
    "good evening"
  ];

  return greetings.includes(
    message.trim().toLowerCase()
  );
}

function parseGeminiResponse(answer) {
  try {
    const cleaned = answer
      .replace(/```json/g, "")
      .replace(/```/g, "")
      .trim();

    return JSON.parse(cleaned);
  } catch (error) {
    console.error(
      "Failed to parse Gemini JSON:",
      error.message
    );

    return {
      title: "Medicine Information",
      summary: answer,
      standaloneAvailable: false,
      personalNote: "",
      medicines: [],
      warning:
        "Please consult a qualified doctor or pharmacist for medicine-specific advice."
    };
  }
}


function buildRAGFallbackAnswer(
  question,
  retrievedMedicines,
  userContext
) {
  const personalMedicines = userContext?.medicines || [];
  const prescriptions = userContext?.prescriptions || [];

  const asksAboutPersonalRecords =
    /\b(my medicines|my medication|my prescriptions|my prescription|what am i taking|what medicines am i taking|medicines am i taking|my current medicines)\b/i.test(question);

  const queryTerms = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(word => word.length > 3 && ![
      "tell", "about", "what", "which", "does",
      "have", "with", "from", "uses", "side",
      "effects", "medicine"
    ].includes(word));

  // Identify personal medicines relevant to the question.
  const matchingPersonalMedicines = personalMedicines.filter(m =>
    queryTerms.some(term =>
      String(m.name || "").toLowerCase().includes(term)
    )
  );

  // Personal medicine information must come from the user's records.
  const personalNote = matchingPersonalMedicines.length
    ? "Your account lists: " +
      matchingPersonalMedicines.map(m =>
        `${m.name} (recorded dosage: ${m.dosage || "not available"}, frequency: ${m.frequency || "not available"})`
      ).join("; ") +
      ". These are records in your account, not confirmation that you are currently taking them."
    : "";

  // Questions specifically about the user's own medicines.
  if (asksAboutPersonalRecords) {
    const medicineSummary = personalMedicines.length
      ? personalMedicines.map(m =>
          `${m.name} — Dosage: ${m.dosage || "Not recorded"}, Frequency: ${m.frequency || "Not recorded"}, Instructions: ${m.instructions || "Not recorded"}`
        ).join("\n")
      : "No active medicines are currently recorded in your account.";

    const prescriptionSummary = prescriptions.length
      ? prescriptions.map(r =>
          `Prescription date: ${
            r.prescription_date
              ? new Date(r.prescription_date).toISOString().slice(0, 10)
              : "Unknown"
          }, Doctor: ${r.doctor_name || "Unknown"}, Summary: ${
            r.ai_summary || "No summary available"
          }`
        ).join("\n")
      : "No completed prescription summaries are available.";

    return {
      answer: {
        title: "Your Medication Records",
        summary:
          `${medicineSummary}\n\nPrescription records:\n${prescriptionSummary}`,
        standaloneAvailable: false,
        personalNote: "This information is taken from your MedCare account.",
        medicines: [],
        warning:
          "These are recorded prescription and medicine details. Please confirm your current treatment with your doctor or pharmacist."
      },
      sources: [],
      verified: false,
      similarity: 0,
      retrievedQuestion: question,
      fallback: true
    };
  }

  // General medicine information from RAG.
  const medicines = (retrievedMedicines || []).map(({ medicine }) => ({
    name: medicine["Medicine Name"] || "Unknown medicine",
    composition:
      medicine["Composition"] || "Not available in dataset",
    uses:
      medicine["Uses"] || "Not available in dataset",
    sideEffects: medicine["Side_effects"]
      ? String(medicine["Side_effects"])
          .split(/[,;]/)
          .map(item => item.trim())
          .filter(Boolean)
      : []
  }));

  const standaloneAvailable = medicines.some(m => {
    const name = m.name.toLowerCase();

    return queryTerms.some(term => name.includes(term)) &&
      !name.includes("+");
  });

  const summary = medicines.length
    ? "Gemini is temporarily unavailable. The following information is retrieved directly from the MedCare medicine database."
    : "Gemini is unavailable, and the MedCare database did not provide sufficient relevant information to answer reliably.";

  return {
    answer: {
      title: "Medicine Information",
      summary,
      standaloneAvailable,
      personalNote,
      medicines,
      warning:
        "This is educational information from the MedCare database. It does not replace professional medical advice."
    },
    sources: buildSources(retrievedMedicines || []),
    verified: false,
    similarity: 0,
    retrievedQuestion: question,
    fallback: true
  };
}


function buildVerificationPrompt({
  question,
  retrievedMedicines
}) {
  const evidence = retrievedMedicines
    .map((result, index) => {
      const medicine = result.medicine;

      return `
MEDICINE ${index + 1}

Name:
${medicine["Medicine Name"] || "Not available"}

Composition:
${medicine["Composition"] || "Not available"}

Uses:
${medicine["Uses"] || "Not available"}

Side Effects:
${medicine["Side_effects"] || "Not available"}

Manufacturer:
${medicine["Manufacturer"] || "Not available"}
`;
    })
    .join("\n-------------------------\n");

  return `
You are the independent verification model for MedCare.

Your task is to independently answer the SAME medical
question using ONLY the provided medicine evidence.

USER QUESTION:
${question}

AVAILABLE MEDICINE EVIDENCE:

${evidence || "No evidence available."}

IMPORTANT OUTPUT FORMAT:

Return ONLY valid JSON.

Do NOT use Markdown.
Do NOT use a code block.
Do NOT add text outside the JSON.

Use EXACTLY this structure:

{
  "title": "Medicine name or topic",
  "summary": "Short summary of the available information",
  "standaloneAvailable": false,
  "medicines": [
    {
      "name": "Medicine name",
      "composition": "Composition",
      "uses": "Uses",
      "sideEffects": [
        "Side effect 1",
        "Side effect 2"
      ]
    }
  ],
  "warning": "Medical safety message"
}

RULES:

1. Use only the provided medicine evidence.

2. Do not invent medical information.

3. Do not blindly agree with another model.

4. Do not diagnose diseases or medical conditions.

5. Do not prescribe medicines.

6. Do not recommend changing, increasing,
   decreasing, or stopping dosage.

7. Do not add unsupported information about
   drug interactions, pregnancy, contraindications,
   or dosage.

8. If the requested medicine does not have a
   standalone entry, set standaloneAvailable to false.

9. If combination medicines contain the requested
   medicine, list those medicines separately.

10. Keep the response concise and factual.

11. If information is unavailable, clearly say so.

Return ONLY the JSON object.
`;
}

// --------------------------------------------------
// CHAT HISTORY (MySQL)
// --------------------------------------------------

// Last N messages as { role, content }, oldest first.
// Used as conversation context for the model.
async function loadRecentHistory(userId, limit = 6) {
  const [rows] = await pool.query(
    `SELECT role, content FROM chat_messages
     WHERE user_id = ?
     ORDER BY id DESC
     LIMIT ?`,
    [userId, limit]
  );

  return rows.reverse();
}

// Saves one full exchange. The assistant's plain-text summary
// goes in `content` (used for prompts), the full JSON in `payload`
// (used by the UI to redraw the answer cards after a reload).
async function saveExchange(userId, userMessage, result) {
  try {
    await pool.query(
      `INSERT INTO chat_messages (user_id, role, content, payload)
       VALUES (?, 'user', ?, NULL)`,
      [userId, userMessage]
    );

    await pool.query(
      `INSERT INTO chat_messages (user_id, role, content, payload)
       VALUES (?, 'assistant', ?, ?)`,
      [
        userId,
        result.answer.summary || "",
        JSON.stringify(result)
      ]
    );
  } catch (error) {
    // Never fail the user's answer because saving failed
    console.error("Failed to save chat history:", error.message);
  }
}

// For GET /chat/history (page reload)
async function getChatHistory(userId, limit = 50) {
  const [rows] = await pool.query(
    `SELECT id, role, content, payload, created_at
     FROM chat_messages
     WHERE user_id = ?
     ORDER BY id DESC
     LIMIT ?`,
    [userId, limit]
  );

  return rows.reverse().map((row) => {
    let payload = row.payload;

    // mysql2 returns JSON columns parsed; MariaDB returns a string
    if (typeof payload === "string") {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = null;
      }
    }

    return {
      id: row.id,
      role: row.role,
      content: row.content,
      result: payload, // full { answer, sources, verified, ... } or null
      createdAt: row.created_at
    };
  });
}

// --------------------------------------------------
// CORE PIPELINE (unchanged logic, plus userContext)
// --------------------------------------------------

async function answerQuestion({
  userMessage,
  history,
  userContext
}) {
  // STEP 1: GREETING

  if (isGreeting(userMessage)) {
    return {
      answer: {
        title: "MedCare",
        summary:
          "Hello! I can help you understand information about medicines, including their uses and commonly reported side effects.",
        standaloneAvailable: false,
        personalNote: "",
        medicines: [],
        warning:
          "This information is educational and should not replace professional medical advice."
      },

      sources: [],

      verified: true,

      similarity: 1,

      retrievedQuestion: userMessage
    };
  }

  // STEP 2: RESOLVE CONVERSATIONAL CONTEXT

  const resolvedQuestion = await resolveQuery(
    userMessage,
    history
  );

  console.log("Resolved question:", resolvedQuestion);

  // STEP 3: RETRIEVE MEDICINES

  const retrievedMedicines = retrieveMedicines(
    resolvedQuestion,
    5
  );

  console.log("Retrieved medicines:");

  retrievedMedicines.forEach(
    ({ medicine, score }, index) => {
      console.log(
        `${index + 1}. ${
          medicine["Medicine Name"]
        } - ${score.toFixed(3)}`
      );
    }
  );

  // STEP 4: NO RELEVANT MEDICINE FOUND
  // (skipped when we have the user's records, so questions like
  // "what medicines am I taking?" can still be answered)

  if (!retrievedMedicines.length && !userContext) {
    return {
      answer: {
        title: "Medicine Information",

        summary:
          "I could not find enough relevant medicine information in the available database to answer this question reliably.",

        standaloneAvailable: false,

        personalNote: "",

        medicines: [],

        warning:
          "Please consult a qualified doctor or pharmacist."
      },

      sources: [],

      verified: false,

      similarity: 0,

      retrievedQuestion: resolvedQuestion
    };
  }

  // STEP 5: BUILD GROUNDED GEMINI PROMPT

  const prompt = buildMedicalPrompt({
    question: resolvedQuestion,
    retrievedMedicines,
    conversationHistory: history,
    userContext
  });

  // STEP 6: GEMINI PRIMARY ANSWER


// STEP 6: GEMINI PRIMARY ANSWER WITH RAG FALLBACK

let geminiRawAnswer;

try {
  geminiRawAnswer = await generateAnswer(prompt, 8000);

  if (!geminiRawAnswer) {
    throw new Error("Gemini returned an empty answer.");
  }

  console.log("Gemini answer generated.");

} catch (error) {
  console.error(
    "Gemini unavailable. Returning RAG fallback:",
    error.message
  );

return buildRAGFallbackAnswer(
  resolvedQuestion,
  retrievedMedicines,
  userContext
);
}

const geminiData = parseGeminiResponse(geminiRawAnswer);


  // STEP 7: GROQ INDEPENDENT VERIFICATION
  // (Groq only sees the medicine database, never the user's records)

  const verificationPrompt = buildVerificationPrompt({
    question: resolvedQuestion,
    retrievedMedicines
  });

  let groqData = null;

  try {
    const groqRawAnswer =
      await generateVerification(verificationPrompt);

    if (groqRawAnswer) {
      console.log("Groq verification answer generated.");
      groqData = parseGeminiResponse(groqRawAnswer);
    }
  } catch (error) {
    console.error(
      "Groq verification failed:",
      error.message
    );
  }

  // STEP 8: JACCARD CONSENSUS

  let verified = false;
  let similarity = 0;

  if (groqData) {
    // Groq has no personal data, so compare without personalNote
    const { personalNote, ...geminiForComparison } = geminiData;

    const verification = verifyAnswers(
      JSON.stringify(geminiForComparison),
      JSON.stringify(groqData),
      CONSENSUS_THRESHOLD
    );

    verified = verification.verified;
    similarity = verification.similarity;

    console.log(
      `Gemini/Groq similarity: ${similarity.toFixed(3)}`
    );
  }

  // STEP 9: RETURN GEMINI ANSWER
  // Similarity is calculated but does not block the answer.

  return {
    answer: geminiData,

    sources: buildSources(retrievedMedicines),

    verified,

    similarity,

    retrievedQuestion: resolvedQuestion
  };
}

// --------------------------------------------------
// PUBLIC ENTRY POINT
// --------------------------------------------------

async function chat({ message, userId }) {
  if (!message || !message.trim()) {
    throw new Error("Message is required.");
  }

  if (!userId) {
    throw new Error("User is required.");
  }

  const userMessage = message.trim();

  // Load history BEFORE saving the new message,
  // so the current question is not duplicated in it.
  const history = await loadRecentHistory(userId, 6);

  let userContext = null;

  try {
    userContext = await getUserContext(userId);
  } catch (error) {
    // Bot still works without personal data
    console.error("Failed to load user context:", error.message);
  }

  const result = await answerQuestion({
    userMessage,
    history,
    userContext
  });

  await saveExchange(userId, userMessage, result);

  return result;
}

// --------------------------------------------------
// BUILD FRONTEND SOURCES
// --------------------------------------------------

function buildSources(retrievedMedicines) {
  return retrievedMedicines.map(
    ({ medicine, score }) => ({
      medicine:
        medicine["Medicine Name"] || "Unknown medicine",

      topic: "Medicine Information",

      source: "MedCare Medicine Dataset",

      source_url: "",

      similarity: Number(score.toFixed(3))
    })
  );
}

module.exports = {
  chat,
  getChatHistory
};