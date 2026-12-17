export const RESUME_FIRST_SENTENCE =
  "Jane Doe is a software engineer with experience building web applications and data pipelines using JavaScript, TypeScript, React, Node and PostgreSQL.";

export const IMPROVED_FIRST_SENTENCE =
  "Jane Doe is a software engineer who builds web applications and data pipelines with JavaScript, TypeScript, React, Node and PostgreSQL.";

export const JOB_DESCRIPTION =
  "We are hiring a software engineer with strong JavaScript, TypeScript, React, Node and PostgreSQL skills. Experience with Docker is preferred. You will build reliable web applications and work with a team to ship quality features.";

export const analysisAiFixture = {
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

export const improvementAiFixture = {
  summary: "The resume is clear and can use stronger action verbs.",
  suggestions: [
    {
      section: "summary",
      original: RESUME_FIRST_SENTENCE,
      improved: IMPROVED_FIRST_SENTENCE,
      reason: "Uses a direct opening and clearer structure.",
      tags: ["clarity", "professional_tone"],
    },
  ],
  actionVerbSuggestions: [
    {
      phrase: "led a team project",
      strongerOptions: ["Directed a team project", "Managed a team project"],
    },
  ],
  tips: ["Keep bullets concise."],
};

export const jobMatchAiFixture = {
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

export const interviewStartAiFixture = {
  question: {
    question: "Tell me about a web application you built.",
    category: "technical",
  },
};

export const interviewAnswerAiFixture = {
  evaluation: {
    score: 82,
    strengths: ["Clear example"],
    missingConcepts: [],
    mistakes: [],
    improvements: ["Add more detail about testing"],
    modelAnswer: "I built a web application and tested each feature before release.",
  },
  nextQuestion: {
    question: "How do you test your code?",
    category: "technical",
  },
  finalSummary: null,
};

export const interviewFinalAiFixture = {
  overallScore: 82,
  topicPerformance: [
    { topic: "Web development", score: 82, note: "Good explanation" },
  ],
  strengths: ["Clear communication"],
  weaknesses: ["Add measurable results"],
  recommendedTopics: ["Testing"],
  summary: "Good interview overall.",
};

export const roadmapAiFixture = {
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
