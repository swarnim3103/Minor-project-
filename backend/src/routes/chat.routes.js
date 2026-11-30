const express = require("express");
const {
  chatController,
  historyController
} = require("../controllers/chat.controller");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

router.post("/", authenticate, chatController);
router.get("/history", authenticate, historyController);

module.exports = router;