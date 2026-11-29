const { chat, getChatHistory } = require("../rag/chat");

async function chatController(req, res) {
  try {
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message is required."
      });
    }

    const result = await chat({
      message,
      userId: req.user.id // from the auth middleware, not req.body
    });

    return res.status(200).json({
      success: true,
      ...result
    });
  } catch (error) {
    console.error("Chat controller error:", error);

    return res.status(500).json({
      success: false,
      message:
        "Unable to process your request right now. Please try again."
    });
  }
}

async function historyController(req, res) {
  try {
    const messages = await getChatHistory(req.user.id);

    return res.status(200).json({
      success: true,
      messages
    });
  } catch (error) {
    console.error("History controller error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load chat history."
    });
  }
}

module.exports = {
  chatController,
  historyController
};