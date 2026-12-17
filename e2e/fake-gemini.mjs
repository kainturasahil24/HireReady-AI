// Test-only preload for browser E2E runs.
// It replaces Gemini HTTP calls with fixed JSON fixtures so browser tests do
// not spend real API quota. All other requests pass through unchanged.

const originalFetch = globalThis.fetch;

const analysisFixture = {
  overallScore: 78,
  summary: "A clear resume with relevant experience.",
  professionalSummary:
    "Jane Doe is a software engineer with experience in web applications and data pipelines.",
  education: [
    {
      institution: "State University",
      degree: "Bachelor of Science",
      fieldOfStudy: "Computer Science",
      startDate: null,
      endDate: null,
      details: null,
    },
  ],
  workExperience: [],
  technicalSkills: ["JavaScript", "TypeScript", "React", "Node", "PostgreSQL"],
  softSkills: [],
  projects: [],
  strengths: ["Clear summary"],
  weaknesses: ["Add measurable results"],
  formattingSuggestions: [
    {
      title: "Use clear headings",
      detail: "Keep section headings consistent.",
      priority: "medium",
    },
  ],
  contentSuggestions: [
    {
      title: "Show impact",
      detail: "Add results to experience bullets.",
      priority: "high",
    },
  ],
  missingKeywords: ["Testing"],
};

const improvementFixture = {
  summary: "The resume is clear and can use stronger action verbs.",
  suggestions: [
    {
      section: "experience",
      original:
        "Built web applications with JavaScript, TypeScript, React, Node and PostgreSQL.",
      improved:
        "Developed web applications with JavaScript, TypeScript, React, Node and PostgreSQL.",
      reason: "Uses a direct action verb and keeps the same facts.",
      tags: ["clarity", "action_verbs"],
    },
  ],
  actionVerbSuggestions: [
    {
      phrase: "Built web applications",
      strongerOptions: ["Developed web applications", "Created web applications"],
    },
  ],
  tips: ["Keep bullets concise."],
};

const jobMatchFixture = {
  semanticRelevance: 82,
  summary: "Strong fit for the role with the core skills.",
  requiredSkills: ["JavaScript", "TypeScript", "React", "Node", "PostgreSQL"],
  preferredSkills: ["Docker"],
  relevantExperience: [
    {
      title: "software engineer",
      company: null,
      whyRelevant: "Matches the target role.",
    },
  ],
  relevantProjects: [],
  recommendations: [
    {
      title: "Show container experience",
      detail: "Mention Docker only if you have used it.",
      priority: "medium",
    },
  ],
};

const interviewStartFixture = {
  question: {
    question: "Tell me about a web application you built.",
    category: "technical",
  },
};

const interviewAnswerFixture = {
  evaluation: {
    score: 82,
    strengths: ["Clear example"],
    missingConcepts: [],
    mistakes: [],
    improvements: ["Add more detail about testing"],
    modelAnswer:
      "I built a web application and tested each feature before release.",
  },
  nextQuestion: {
    question: "How do you test your code?",
    category: "technical",
  },
  finalSummary: null,
};

const interviewFinalFixture = {
  overallScore: 82,
  topicPerformance: [
    { topic: "Web development", score: 82, note: "Good explanation" },
  ],
  strengths: ["Clear communication"],
  weaknesses: ["Add measurable results"],
  recommendedTopics: ["Testing"],
  summary: "Good interview overall.",
};

const roadmapFixture = {
  summary: "A practical plan for the target role.",
  skillPlan: [
    {
      skill: "Testing",
      priority: "high",
      reason: "Tests prove quality.",
      project: "Test a small API",
      task: "Write unit tests",
      duration: "2 weeks",
    },
  ],
  phases: [
    {
      title: "Phase 1: Testing",
      duration: "4 weeks",
      focus: "Build test habits",
      skills: ["Testing"],
      tasks: ["Write unit tests for one project"],
      milestone: "A tested project",
    },
  ],
  projects: [
    {
      title: "Tested API",
      description: "A small API with automated tests.",
      skills: ["Testing"],
    },
  ],
  tips: ["Apply to one role each week."],
};

function pickFixture(rawRequest) {
  if (rawRequest.includes("resume analyst for HireReady AI")) {
    return analysisFixture;
  }
  if (rawRequest.includes("You are an expert resume writer")) {
    return improvementFixture;
  }
  if (rawRequest.includes("compare a resume with a job description")) {
    return jobMatchFixture;
  }
  if (rawRequest.includes("builds practical learning roadmaps")) {
    return roadmapFixture;
  }
  if (rawRequest.includes("Generate the final interview report")) {
    return interviewFinalFixture;
  }
  if (rawRequest.includes("Evaluation rules:")) {
    return interviewAnswerFixture;
  }
  if (rawRequest.includes("Ask the first interview question")) {
    return interviewStartFixture;
  }
  return null;
}

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  if (!url.includes("generativelanguage.googleapis.com")) {
    return originalFetch(input, init);
  }

  let rawBody = "";
  if (typeof init?.body === "string") {
    rawBody = init.body;
  } else if (init?.body && typeof init.body === "object") {
    try {
      rawBody = JSON.stringify(init.body);
    } catch {
      rawBody = "";
    }
  }

  const fixture = pickFixture(rawBody);
  if (!fixture) {
    return new Response(
      JSON.stringify({ error: { message: "No fake Gemini fixture matched." } }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }

  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: JSON.stringify(fixture) }],
          },
          finishReason: "STOP",
        },
      ],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
};
