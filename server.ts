import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SUBMISSIONS_FILE = path.join(process.cwd(), "submissions.json");

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Ensure submissions file exists
  if (!fs.existsSync(SUBMISSIONS_FILE)) {
    fs.writeFileSync(SUBMISSIONS_FILE, JSON.stringify([]));
  }

  // In-memory storage for demo purposes
  // In a real app, this would be a database
  let formData = {
    title: 'វិញ្ញាសាប្រឡងមិនទាន់ដាក់ឈ្មោះ',
    description: 'សូមបញ្ចូលការពិពណ៌នាអំពីការប្រឡងនៅទីនេះ...',
    questions: [],
    settings: {
      durationMinutes: 60,
      shuffleQuestions: false,
      showResultsImmediately: true,
      themeColor: 'indigo'
    }
  };

  const getSubmissions = () => {
    try {
      return JSON.parse(fs.readFileSync(SUBMISSIONS_FILE, 'utf-8'));
    } catch (e) {
      return [];
    }
  };

  const saveSubmissions = (data: any[]) => {
    fs.writeFileSync(SUBMISSIONS_FILE, JSON.stringify(data, null, 2));
  };

  // API Routes
  app.get("/api/form", (req, res) => {
    res.json(formData);
  });

  app.post("/api/form", (req, res) => {
    formData = req.body;
    res.json({ success: true });
  });

  app.get("/api/submissions", (req, res) => {
    res.json(getSubmissions());
  });

  app.post("/api/submissions", (req, res) => {
    const submissions = getSubmissions();
    const submission = {
      ...req.body,
      id: `sub-${Date.now()}`,
      date: new Date().toISOString()
    };
    submissions.unshift(submission);
    saveSubmissions(submissions);
    res.json({ success: true, id: submission.id });
  });

  app.delete("/api/submissions", (req, res) => {
    try {
      console.log("Request received: DELETE /api/submissions");
      saveSubmissions([]);
      console.log("Successfully cleared submissions.json");
      res.status(200).json({ message: "Submissions cleared successfully", count: 0 });
    } catch (error) {
      console.error("Error in DELETE /api/submissions:", error);
      res.status(500).json({ message: "Failed to clear submissions from file system" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
