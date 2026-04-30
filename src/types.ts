export enum QuestionType {
  MULTIPLE_CHOICE = 'multiple_choice',
  CHECKBOXES = 'checkboxes',
  SHORT_ANSWER = 'short_answer',
  PARAGRAPH = 'paragraph',
  IMAGE = 'image',
  VIDEO = 'video',
  SECTION = 'section',
  HEADING = 'heading',
}

export interface Option {
  id: string;
  text: string;
  isCorrect?: boolean;
}

export interface Question {
  id: string;
  type: QuestionType;
  title: string;
  options: Option[];
  points: number;
  required: boolean;
  mediaUrl?: string;
}

export interface ExamForm {
  id: string;
  title: string;
  description: string;
  questions: Question[];
  settings: {
    durationMinutes: number;
    shuffleQuestions: boolean;
    showResultsImmediately: boolean;
    showCorrectAnswers: boolean;
    autoSubmitOnTimeout: boolean;
    themeColor: 'indigo' | 'rose' | 'emerald' | 'amber';
  };
}
