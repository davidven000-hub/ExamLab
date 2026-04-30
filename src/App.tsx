/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { Plus, Trash2, Eye, Edit3, CheckCircle2, GripVertical, Settings2, Image as ImageIcon, Copy, Share2, Sparkles, FileText, Loader2, Upload, Type as TypeIcon, PlayCircle, Layers, ArrowDownToLine, Download, FileSpreadsheet, X, Calendar } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI, Type } from "@google/genai";
import * as XLSX from 'xlsx';
import { QRCodeSVG } from 'qrcode.react';
import { ExamForm, Question, QuestionType, Option } from './types';

// Initialize Gemini AI
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const INITIAL_FORM: ExamForm = {
  id: 'default',
  title: 'វិញ្ញាសាប្រឡងមិនទាន់ដាក់ឈ្មោះ',
  description: 'សូមបញ្ចូលការពិពណ៌នាអំពីការប្រឡងនៅទីនេះ...',
  questions: [
    {
      id: 'q1',
      type: QuestionType.MULTIPLE_CHOICE,
      title: 'សំណួរទី ១',
      options: [
        { id: 'o1', text: 'ជម្រើសទី ១', isCorrect: false },
        { id: 'o2', text: 'ជម្រើសទី ២', isCorrect: true }
      ],
      points: 1,
      required: true
    }
  ],
  settings: {
    durationMinutes: 60,
    shuffleQuestions: false,
    showResultsImmediately: true,
    showCorrectAnswers: true,
    autoSubmitOnTimeout: true,
    themeColor: 'indigo'
  }
};

export default function App() {
  const [form, setForm] = useState<ExamForm>(INITIAL_FORM);
  const [isLoaded, setIsLoaded] = useState(false);

  // Form Persistence & Sync
  useEffect(() => {
    const fetchForm = async () => {
      try {
        const res = await fetch('/api/form');
        const data = await res.json();
        if (data.questions) {
          setForm(data);
        }
        setIsLoaded(true);
      } catch (e) {
        console.error("Failed to load form from API", e);
        setIsLoaded(true);
      }
    };
    fetchForm();
  }, []);

  const saveForm = async (newForm: ExamForm) => {
    try {
      await fetch('/api/form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newForm)
      });
    } catch (e) {
      console.error("Failed to save form", e);
    }
  };

  useEffect(() => {
    if (isLoaded) {
      saveForm(form);
    }
  }, [form, isLoaded]);

  const isStudentMode = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('mode') === 'student' : false;
  const [activeTab, setActiveTab] = useState<'edit' | 'preview' | 'results' | 'settings' | 'management' | 'export'>('edit');
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>('q1');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, any>>({});
  const [startTime, setStartTime] = useState<number | null>(null);
  const [isExamSubmitted, setIsExamSubmitted] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [studentName, setStudentName] = useState('');

  useEffect(() => {
    if (isStudentMode) {
      const timer = setTimeout(() => setShowSplash(false), 2500);
      return () => clearTimeout(timer);
    } else {
      setShowSplash(false);
    }
  }, [isStudentMode]);
  const [studentGrade, setStudentGrade] = useState('');
  const [currentScore, setCurrentScore] = useState<{score: number, total: number} | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [shuffledQuestions, setShuffledQuestions] = useState<Question[]>([]);

  // Timer logic for student mode
  useEffect(() => {
    let interval: any;
    if (startTime && !isExamSubmitted && timeLeft !== null && timeLeft > 0) {
      interval = setInterval(() => {
        setTimeLeft(prev => {
          if (prev === null || prev <= 1) {
            clearInterval(interval);
            if (prev === 1 && form.settings.autoSubmitOnTimeout) {
              handleExamSubmit(); // Auto submit when time is up if setting is enabled
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [startTime, isExamSubmitted, timeLeft, form.settings.autoSubmitOnTimeout]);

  // Initialize timer and shuffled questions when exam starts
  useEffect(() => {
    if (startTime && !isExamSubmitted) {
      if (form.settings.durationMinutes > 0) {
        setTimeLeft(form.settings.durationMinutes * 60);
      } else {
        setTimeLeft(null);
      }

      if (form.settings.shuffleQuestions) {
        // Only shuffle questions that are not sections/headings OR shuffle everything?
        // Usually you shuffle questions within sections, but here we'll just shuffle all questions for simplicity
        // while preserving sections if possible. For now, simple shuffle:
        setShuffledQuestions([...form.questions].sort(() => Math.random() - 0.5));
      } else {
        setShuffledQuestions(form.questions);
      }
    }
  }, [startTime]);
  
  // Automatically switch to preview if in student mode
  useEffect(() => {
    if (isStudentMode) {
      setActiveTab('preview');
    }
  }, [isStudentMode]);

  // Real Submissions State
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [selectedSubmission, setSelectedSubmission] = useState<any | null>(null);

  useEffect(() => {
    const fetchSubmissions = async () => {
      try {
        const res = await fetch('/api/submissions');
        const data = await res.json();
        setSubmissions(data);
      } catch (e) {
        console.error("Failed to fetch submissions", e);
      }
    };
    
    if (activeTab === 'results') {
      fetchSubmissions();
      // Auto refresh every 5 seconds when on results tab
      const interval = setInterval(fetchSubmissions, 5000);
      return () => clearInterval(interval);
    }
  }, [activeTab]);
  
  // AI States
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [aiConfig, setAiConfig] = useState({
    count: 5,
    type: 'mixed' as 'mixed' | QuestionType,
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const themeColors = {
    indigo: 'from-indigo-600 to-violet-500 shadow-indigo-200 ring-indigo-500 text-indigo-600 bg-indigo-50 border-indigo-200 focus:ring-indigo-50/50 focus:border-indigo-500',
    rose: 'from-rose-600 to-pink-500 shadow-rose-200 ring-rose-500 text-rose-600 bg-rose-50 border-rose-200 focus:ring-rose-50/50 focus:border-rose-500',
    emerald: 'from-emerald-600 to-teal-500 shadow-emerald-200 ring-emerald-500 text-emerald-600 bg-emerald-50 border-emerald-200 focus:ring-emerald-50/50 focus:border-emerald-500',
    amber: 'from-amber-600 to-orange-500 shadow-amber-200 ring-amber-500 text-amber-600 bg-amber-50 border-amber-200 focus:ring-amber-50/50 focus:border-amber-500',
  };

  const currentTheme = themeColors[form.settings.themeColor];

  const shareUrl = `${window.location.origin}${window.location.pathname}?mode=student`;

  const addQuestion = (type: QuestionType = QuestionType.MULTIPLE_CHOICE) => {
    const newId = `q${Date.now()}`;
    const newQuestion: Question = {
      id: newId,
      type: type,
      title: type === QuestionType.SECTION ? 'ផ្នែកថ្មី' : (type === QuestionType.HEADING ? 'ចំណងជើង និងការពិពណ៌នាថ្មី' : (type === QuestionType.IMAGE ? 'រូបភាព' : (type === QuestionType.VIDEO ? 'វីដេអូ' : 'សំណួរថ្មី'))),
      options: (type === QuestionType.MULTIPLE_CHOICE || type === QuestionType.CHECKBOXES) ? [
        { id: `o${Date.now()}-1`, text: 'ជម្រើសទី ១' }
      ] : [],
      points: (type === QuestionType.SECTION || type === QuestionType.HEADING || type === QuestionType.IMAGE || type === QuestionType.VIDEO) ? 0 : 1,
      required: false,
      mediaUrl: ''
    };
    setForm(prev => ({ ...prev, questions: [...prev.questions, newQuestion] }));
    setActiveQuestionId(newId);
    
    // Auto scroll to new question in edit mode
    setTimeout(() => {
      const el = document.getElementById(newId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  const scrollToAi = () => {
    const aiSection = document.getElementById('ai-builder');
    if (aiSection) {
      aiSection.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const updateQuestion = (id: string, updates: Partial<Question>) => {
    setForm(prev => ({
      ...prev,
      questions: prev.questions.map(q => q.id === id ? { ...q, ...updates } : q)
    }));
  };

  const removeQuestion = (id: string) => {
    setForm(prev => ({
      ...prev,
      questions: prev.questions.filter(q => q.id !== id)
    }));
  };

  const addOption = (qId: string) => {
    const q = form.questions.find(q => q.id === qId);
    if (!q) return;
    const newOption: Option = {
      id: `o${Date.now()}`,
      text: `ជម្រើសទី ${q.options.length + 1}`
    };
    updateQuestion(qId, { options: [...q.options, newOption] });
  };

  const updateOption = (qId: string, oId: string, text: string) => {
    const q = form.questions.find(q => q.id === qId);
    if (!q) return;
    updateQuestion(qId, {
      options: q.options.map(o => o.id === oId ? { ...o, text } : o)
    });
  };

  const removeOption = (qId: string, oId: string) => {
    const q = form.questions.find(q => q.id === qId);
    if (!q) return;
    updateQuestion(qId, {
      options: q.options.filter(o => o.id !== oId)
    });
  };

  const setCorrectAnswer = (qId: string, oId: string) => {
    const q = form.questions.find(q => q.id === qId);
    if (!q) return;
    updateQuestion(qId, {
      options: q.options.map(o => ({
        ...o,
        isCorrect: q.type === QuestionType.MULTIPLE_CHOICE ? o.id === oId : (o.id === oId ? !o.isCorrect : o.isCorrect)
      }))
    });
  };

  const duplicateQuestion = (id: string) => {
    const q = form.questions.find(q => q.id === id);
    if (!q) return;
    const newId = `q${Date.now()}`;
    const newQuestion: Question = {
      ...q,
      id: newId,
      options: q.options.map(o => ({ ...o, id: `o${Date.now()}-${Math.random()}` }))
    };
    const index = form.questions.findIndex(q => q.id === id);
    const newQuestions = [...form.questions];
    newQuestions.splice(index + 1, 0, newQuestion);
    setForm(prev => ({ ...prev, questions: newQuestions }));
    setActiveQuestionId(newId);
  };

  const handleExamSubmit = async () => {
    if (!studentName.trim() || !studentGrade.trim()) {
      alert("សូមបញ្ចូលឈ្មោះ និងថ្នាក់របស់អ្នកមុននឹងបញ្ជូន!");
      return;
    }

    let score = 0;
    let totalPoints = 0;

    form.questions.forEach(q => {
      if (q.type === QuestionType.SECTION || q.type === QuestionType.HEADING || q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) return;
      
      totalPoints += q.points;
      const answer = previewAnswers[q.id];
      
      if (q.type === QuestionType.MULTIPLE_CHOICE) {
        const correctOption = q.options.find(o => o.isCorrect);
        if (correctOption && answer === correctOption.id) {
          score += q.points;
        }
      } else if (q.type === QuestionType.CHECKBOXES) {
        const correctOptionIds = q.options.filter(o => o.isCorrect).map(o => o.id);
        const selectedIds = Array.isArray(answer) ? answer : [];
        const isExactlyCorrect = correctOptionIds.length === selectedIds.length && 
                                correctOptionIds.every(id => selectedIds.includes(id));
        if (isExactlyCorrect) {
          score += q.points;
        }
      } else if (q.type === QuestionType.SHORT_ANSWER || q.type === QuestionType.PARAGRAPH) {
        if (answer && answer.trim()) {
          // Subjective
        }
      }
    });

    const submissionData = {
      studentName,
      studentGrade,
      score,
      total: totalPoints,
      time: startTime ? `${Math.floor((Date.now() - startTime) / 60000)} នាទី` : '0 នាទី',
      answers: previewAnswers,
    };

    try {
      const res = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submissionData)
      });
      if (res.ok) {
        setCurrentScore({ score, total: totalPoints });
        setIsExamSubmitted(true);
        setTimeLeft(null);
      }
    } catch (e) {
      console.error("Failed to submit exam", e);
      alert("មានបញ្ហាក្នុងការបញ្ជូន។ សូមព្យាយាមម្តងទៀត។");
    }
  };

  const clearSubmissions = async (silent = false) => {
    if (!silent && !window.confirm("តើអ្នកពិតជាចង់លុបទិន្នន័យសិស្សទាំងអស់មែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់ក្រោយបានទេ។")) {
      return;
    }
    
    try {
      console.log("Sending delete request to server...");
      const res = await fetch('/api/submissions', { 
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' }
      });
      
      const data = await res.json();
      console.log("Server response:", data);

      if (res.ok) {
        setSubmissions([]);
        alert("ទិន្នន័យត្រូវបានលុបដោយជោគជ័យ!");
        setActiveTab('results'); // Switch back to results to see the empty state
      } else {
        alert(`ការលុបបានបរាជ័យ: ${data.message || 'Unknown error'}`);
      }
    } catch (e) {
      console.error("Failed to clear submissions", e);
      alert("មានបញ្ហាបច្ចេកទេស។ សូមព្យាយាមម្តងទៀត។");
    }
  };

  const exportToExcel = () => {
    if (submissions.length === 0) {
      alert("មិនមានទិន្នន័យសម្រាប់នាំចេញទេ!");
      return;
    }

    try {
      const data = submissions.map(sub => {
        const row: any = {
          'ឈ្មោះសិស្ស': sub.studentName,
          'ថ្នាក់': sub.studentGrade || '',
          'ពិន្ទុ': sub.score,
          'ពិន្ទុសរុប': sub.total,
          'ភាគរយ %': ((sub.score / (sub.total || 1)) * 100).toFixed(1) + '%',
          'រយៈពេលប្រើ': sub.time,
          'កាលបរិច្ឆេទ': new Date(sub.date).toLocaleString('kh-KH'),
        };

        // Add detailed answers for each question
        form.questions.forEach((q, idx) => {
          if (q.type === QuestionType.SECTION || q.type === QuestionType.HEADING || q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) return;
          
          const questionTitle = q.title || `សំណួរទី ${idx + 1}`;
          const answer = sub.answers?.[q.id];
          
          if (q.type === QuestionType.MULTIPLE_CHOICE) {
            const opt = q.options.find(o => o.id === answer);
            row[questionTitle] = opt ? opt.text : (answer || '');
          } else if (q.type === QuestionType.CHECKBOXES) {
            const selectedOpts = q.options.filter(o => (answer || []).includes(o.id)).map(o => o.text);
            row[questionTitle] = selectedOpts.join(', ');
          } else {
            row[questionTitle] = answer || '';
          }
        });

        return row;
      });

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "លទ្ធផលប្រឡង");
      
      // Auto-size columns (rough estimate)
      const max_width = data.reduce((w, r) => Math.max(w, Object.keys(r).length), 0);
      worksheet['!cols'] = Array(max_width).fill({ wch: 25 });

      XLSX.writeFile(workbook, `${form.title}_Results.xlsx`);
    } catch (error) {
      console.error("Export error:", error);
      alert("មានបញ្ហាក្នុងការនាំចេញទិន្នន័យ Excel។");
    }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsAiLoading(true);
    setAiError(null);

    try {
      const base64Data = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result?.toString().split(',')[1] || '');
        reader.readAsDataURL(file);
      });

      const typeInstruction = aiConfig.type === 'mixed' 
        ? "Generate a mix of multiple choice, checkboxes, and short answers."
        : `Generate ONLY ${aiConfig.type.replace('_', ' ')} type questions.`;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              {
                inlineData: {
                  mimeType: file.type,
                  data: base64Data,
                },
              },
              {
                text: `Analyze this document and generate exactly ${aiConfig.count} high-quality exam questions based on its content. ${typeInstruction} Return the results in Khmer language for titles and options. Ensure at least one option is marked as correct for multiple choice or checkbox questions.`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    type: { 
                      type: Type.STRING, 
                      enum: [QuestionType.MULTIPLE_CHOICE, QuestionType.CHECKBOXES, QuestionType.SHORT_ANSWER, QuestionType.PARAGRAPH] 
                    },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          text: { type: Type.STRING },
                          isCorrect: { type: Type.BOOLEAN }
                        },
                        required: ["text"]
                      }
                    },
                    points: { type: Type.NUMBER },
                    required: { type: Type.BOOLEAN }
                  },
                  required: ["title", "type", "points", "required"]
                }
              }
            },
            required: ["questions"]
          }
        }
      });

      const result = JSON.parse(response.text || '{}');
      if (result.questions && Array.isArray(result.questions)) {
        const generatedQuestions: Question[] = result.questions.map((q: any) => ({
          ...q,
          id: `ai-${Date.now()}-${Math.random()}`,
          options: (q.options || []).map((o: any) => ({
            ...o,
            id: `o-${Date.now()}-${Math.random()}`
          }))
        }));

        setForm(prev => ({
          ...prev,
          questions: [...prev.questions, ...generatedQuestions]
        }));
      }
    } catch (error) {
      console.error("AI Generation Error:", error);
      setAiError("មានបញ្ហាក្នុងការបង្កើតសំណួរដោយស្វ័យប្រវត្តិ។ សូមព្យាយាមម្តងទៀត។");
    } finally {
      setIsAiLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="min-h-screen font-sans pb-20 selection:bg-indigo-100">
      {/* Splash Screen for Students */}
      {isStudentMode && showSplash && (
        <div className="fixed inset-0 z-[100] bg-white flex flex-col items-center justify-center p-8 text-center space-y-8 animate-in fade-in duration-700">
          <div className="w-24 h-24 bg-gradient-to-tr from-indigo-600 to-violet-500 rounded-3xl flex items-center justify-center shadow-2xl shadow-indigo-200 rotate-6 animate-bounce">
            <Sparkles className="w-12 h-12 text-white" />
          </div>
          <div className="space-y-2">
            <h1 className="text-4xl font-black text-slate-800 tracking-tight">ExamLab</h1>
            <p className="text-slate-400 font-black uppercase tracking-[0.2em] text-[10px]">Professional Exam System</p>
          </div>
          <div className="w-48 h-1 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-600 animate-[loading_2s_ease-in-out_infinite]" style={{ width: '40%' }} />
          </div>
        </div>
      )}

      {/* Dynamic Header */}
      {!isStudentMode ? (
        <header className="sticky top-0 z-50 bg-white/70 backdrop-blur-xl border-b border-slate-200/60 px-4 md:px-8 py-4 no-print">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 shrink-0">
              <div className="w-10 h-10 bg-gradient-to-tr from-indigo-600 to-violet-500 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-200 rotate-3 transition-transform hover:rotate-0">
                <Plus className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-black text-slate-900 tracking-tight leading-none">
                   Exam<span className="text-indigo-600">Lab</span>
                </h1>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
                   រៀបរៀងដោយ វ៉ែន ដាវីដ
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-1 bg-slate-100/80 p-1.5 rounded-2xl border border-slate-200/50 overflow-x-auto no-scrollbar">
              <button 
                onClick={() => setActiveTab('edit')}
                className={`flex items-center gap-2 px-3 md:px-5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === 'edit' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200/50 scale-105' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Edit3 className="w-4 h-4" />
                <span className="hidden sm:inline">រចនា</span>
              </button>
              <button 
                onClick={() => {
                  setActiveTab('preview');
                  setStartTime(Date.now());
                  setIsExamSubmitted(false);
                  setPreviewAnswers({});
                }}
                className={`flex items-center gap-2 px-3 md:px-5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === 'preview' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200/50 scale-105' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Eye className="w-4 h-4" />
                <span className="hidden sm:inline">មើលសាកល្បង</span>
              </button>
              <button 
                onClick={() => setActiveTab('results')}
                className={`flex items-center gap-2 px-3 md:px-5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === 'results' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200/50 scale-105' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Layers className="w-4 h-4" />
                <span className="hidden sm:inline">លទ្ធផល</span>
              </button>
              <button 
                onClick={() => setActiveTab('export')}
                className={`flex items-center gap-2 px-3 md:px-5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === 'export' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200/50 scale-105' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">នាំចេញ</span>
              </button>
              <button 
                onClick={() => setActiveTab('management')}
                className={`flex items-center gap-2 px-3 md:px-5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === 'management' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200/50 scale-105' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">សម្អាត</span>
              </button>
              <button 
                onClick={() => setActiveTab('settings')}
                className={`flex items-center gap-2 px-3 md:px-5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === 'settings' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200/50 scale-105' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Settings2 className="w-4 h-4" />
                <span className="hidden sm:inline">កំណត់</span>
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden lg:flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-300">
                 <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
                 រក្សាទុកក្នុង Cloud រួចរាល់
              </div>
              <button className="hidden md:flex items-center gap-2 px-4 py-2.5 text-slate-600 font-medium hover:bg-slate-100 rounded-xl transition-all active:scale-95">
                <Settings2 className="w-5 h-5" />
              </button>
              <button 
                onClick={() => setShowShareModal(true)}
                className="bg-slate-900 text-white px-7 py-2.5 rounded-xl font-bold hover:shadow-2xl hover:shadow-slate-300 transition-all active:scale-95 flex items-center gap-2 group"
              >
                ផ្ញើចេញ
                <CheckCircle2 className="w-4 h-4 text-indigo-400 group-hover:translate-x-1 transition-transform" />
              </button>
            </div>
          </div>
        </header>
      ) : (
        <header className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-xl border-b border-slate-200/60 px-6 py-4 no-print shadow-sm">
          <div className="max-w-7xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                 <div className="w-10 h-10 bg-gradient-to-tr from-indigo-600 to-violet-500 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-100 rotate-3">
                    <Sparkles className="w-5 h-5 text-white" />
                 </div>
                 <div className="hidden sm:block">
                    <span className="font-black text-slate-900 tracking-tight block leading-tight">ExamLab</span>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">{form.title}</span>
                 </div>
              </div>

              <div className="flex items-center gap-6">
                 {timeLeft !== null && (
                   <div className="flex flex-col items-end">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">ពេលវេលានៅសល់</span>
                      <span className={`text-2xl font-mono font-black tabular-nums transition-colors ${timeLeft < 60 ? 'text-red-600 animate-pulse' : 'text-indigo-600'}`}>
                        {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
                      </span>
                   </div>
                 )}
                 <div className="h-10 w-px bg-slate-100 hidden sm:block" />
                 <div className="hidden sm:flex flex-col items-end">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">ឈ្មោះសិស្ស</span>
                    <span className="text-sm font-black text-slate-700">{studentName || 'ភ្ញៀវ'}</span>
                 </div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
               <motion.div 
                  initial={{ width: 0 }}
                  animate={{ 
                    width: `${(Object.keys(previewAnswers).length / form.questions.filter(q => q.type !== QuestionType.SECTION && q.type !== QuestionType.HEADING && q.type !== QuestionType.IMAGE && q.type !== QuestionType.VIDEO).length) * 100}%` 
                  }}
                  className={`h-full bg-gradient-to-r ${currentTheme.split(' ')[0]} ${currentTheme.split(' ')[1]}`}
               />
            </div>
          </div>
        </header>
      )}

      {/* Share Modal */}
      <AnimatePresence>
        {showShareModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowShareModal(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white rounded-[2.5rem] w-full max-w-lg shadow-2xl overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-full h-2 bg-indigo-500" />
              
              <div className="p-8 md:p-10 space-y-8">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-tr from-indigo-600 to-violet-500 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-100 rotate-3">
                      <Sparkles className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h3 className="text-xl font-black text-slate-800">ExamLab</h3>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Share Exam</p>
                    </div>
                  </div>
                  <button onClick={() => setShowShareModal(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                <div className="bg-slate-50 flex flex-col items-center justify-center p-8 rounded-[2rem] border-2 border-slate-100 space-y-6">
                  <div className="bg-white p-6 rounded-3xl shadow-xl shadow-slate-200/50 border border-slate-100">
                    <QRCodeSVG 
                      value={shareUrl} 
                      size={180}
                      level="H"
                      includeMargin={false}
                      imageSettings={{
                        src: "", // No image in middle for now to keep it clean
                        height: 0,
                        width: 0,
                        excavate: true,
                      }}
                    />
                  </div>
                  <div className="text-center space-y-1">
                    <p className="text-sm font-black text-slate-800">ស្កែន QR កូដ ដើម្បីចូលប្រឡង</p>
                    <p className="text-xs text-slate-400 font-medium leading-relaxed max-w-[200px] mx-auto">
                      សិស្សអាចប្រើកាមេរ៉ាទូរស័ព្ទដើម្បីស្កែន និងចូលរួមបានភ្លាមៗ
                    </p>
                  </div>
                </div>
                
                <div className="space-y-4">
                  <p className="text-slate-500 text-xs font-bold uppercase tracking-widest text-center">ឬ ចម្លងតំណភ្ជាប់</p>
                  <div className="relative group">
                    <input 
                      readOnly 
                      value={shareUrl}
                      className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 pr-32 text-slate-700 font-bold outline-none group-focus-within:border-indigo-500 transition-all text-xs overflow-hidden text-ellipsis whitespace-nowrap"
                    />
                    <button 
                      onClick={() => {
                        navigator.clipboard.writeText(shareUrl);
                        alert("ចម្លងតំណភ្ជាប់រួចរាល់!");
                      }}
                      className="absolute right-2 top-2 bottom-2 bg-indigo-600 text-white px-5 rounded-xl text-[10px] font-black hover:bg-indigo-500 transition-all flex items-center gap-2"
                    >
                      <Copy className="w-4 h-4" /> ចម្លង
                    </button>
                  </div>
                </div>

                <p className="text-[10px] text-center text-slate-400 font-medium">
                  តំណភ្ជាប់នេះដំណើរការគ្រប់ឧបករណ៍ទាំងអស់ (ទូរស័ព្ទ ថេប្លេត និងកុំព្យូទ័រ)
                </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <main className={`max-w-4xl mx-auto px-4 relative ${isStudentMode ? 'pt-8' : 'mt-16'}`}>
        {/* Floating Countdown Timer - Only shown to students */}
        {timeLeft !== null && isStudentMode && (
          <div className="fixed top-6 right-6 z-[60] bg-white/90 backdrop-blur-md px-6 py-3 rounded-2xl shadow-xl border border-indigo-100 flex items-center gap-3 animate-in fade-in slide-in-from-right-4 no-print">
            <div className={`w-2 h-2 rounded-full ${timeLeft < 60 ? 'bg-red-500 animate-pulse' : 'bg-indigo-500'}`} />
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">ពេលវេលានៅសល់:</span>
            <span className={`text-xl font-mono font-black ${timeLeft < 60 ? 'text-red-600' : 'text-indigo-600'} leading-none`}>
              {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
            </span>
          </div>
        )}
        {activeTab === 'edit' ? (
          <div className="space-y-12">
            {/* Form Title Card */}
            <div className="glass-card rounded-[3rem] shadow-2xl shadow-slate-200/50 p-10 md:p-20 space-y-8 relative overflow-hidden">
              <div className={`absolute top-0 left-0 w-2.5 h-full bg-gradient-to-b ${currentTheme.split(' ')[0]} ${currentTheme.split(' ')[1]}`} />
              <input 
                type="text"
                value={form.title}
                onChange={(e) => setForm(prev => ({ ...prev, title: e.target.value }))}
                className="w-full text-5xl font-black text-slate-800 border-b-2 border-transparent focus:border-slate-100 outline-none pb-12 pt-10 placeholder:text-slate-200 transition-all font-serif leading-tight mb-4"
                placeholder="ចំណងជើងវិញ្ញាសា"
              />
              <textarea 
                value={form.description}
                onChange={(e) => setForm(prev => ({ ...prev, description: e.target.value }))}
                className="w-full text-xl text-slate-500 border-none focus:ring-0 outline-none pb-1 resize-none placeholder:text-slate-300 leading-relaxed font-medium"
                placeholder="សូមបញ្ជាក់ខ្លឹមសារសង្ខេបអំពីការប្រឡង..."
                rows={2}
              />
            </div>

            {/* AI Generator Helper Card */}
            <div id="ai-builder" className="bg-gradient-to-br from-slate-900 to-indigo-950 rounded-3xl p-8 md:p-12 shadow-2xl relative overflow-hidden group">
               <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full -mr-32 -mt-32 blur-[100px] transition-all group-hover:bg-indigo-500/20" />
               <div className="relative z-10 space-y-10">
                  <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                    <div className="space-y-4">
                       <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-500/20 text-indigo-300 rounded-full text-xs font-black uppercase tracking-widest border border-indigo-500/30">
                          <Sparkles className="w-3 h-3" />
                          AI ជំនួយឆ្លាតវៃ (Magic Build)
                       </div>
                       <h2 className="text-3xl md:text-4xl font-black text-white leading-tight">
                          បង្កើតវិញ្ញាសាដោយ <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-violet-300">ស្វ័យប្រវត្តិ</span>
                       </h2>
                    </div>
                    
                    <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={handleFileUpload} 
                        className="hidden" 
                        accept=".pdf,.png,.jpg,.jpeg,.webp" 
                      />
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isAiLoading}
                        className={`flex items-center justify-center gap-3 px-10 py-5 rounded-2xl font-black transition-all ${isAiLoading ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : 'bg-white text-slate-900 hover:scale-105 active:scale-95 shadow-2xl shadow-indigo-500/20'}`}
                      >
                         {isAiLoading ? (
                            <>
                              <Loader2 className="w-6 h-6 animate-spin" />
                              កំពុងដំណើរការ...
                            </>
                         ) : (
                            <>
                              <Upload className="w-6 h-6" />
                              ចាប់ផ្តើមបង្កើត
                            </>
                         )}
                      </button>
                    </div>
                  </div>

                  {/* AI Options Selection */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-6 border-t border-white/5">
                     <div className="space-y-3">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                           <FileText className="w-3 h-3" /> បរិមាណសំណួរ
                        </label>
                        <div className="relative group/count">
                           <input 
                              type="number"
                              value={aiConfig.count}
                              onChange={(e) => setAiConfig(prev => ({ ...prev, count: Math.max(1, parseInt(e.target.value) || 1) }))}
                              min="1"
                              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 pb-8 text-white text-3xl font-black outline-none focus:border-indigo-500 focus:bg-white/10 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none text-center"
                              placeholder="0"
                           />
                           <div className="absolute left-1/2 -translate-x-1/2 bottom-2 text-slate-500 text-[10px] font-black uppercase tracking-widest pointer-events-none group-focus-within/count:text-indigo-400 transition-colors">
                              ចំនួនសំណួរ
                           </div>
                        </div>
                     </div>

                     <div className="space-y-3 lg:col-span-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                           <Edit3 className="w-3 h-3" /> ប្រភេទសំណួរដែលចង់បាន
                        </label>
                        <div className="flex flex-wrap gap-2">
                           {[
                              { id: 'mixed', label: 'លាយគ្នា' },
                              { id: QuestionType.MULTIPLE_CHOICE, label: 'ជម្រើសរើសមួយ' },
                              { id: QuestionType.CHECKBOXES, label: 'ជម្រើសរើសច្រើន' },
                              { id: QuestionType.SHORT_ANSWER, label: 'ចម្លើយខ្លី' },
                              { id: QuestionType.PARAGRAPH, label: 'អត្ថបទវែង' },
                           ].map((item) => (
                              <button 
                                 key={item.id}
                                 onClick={() => setAiConfig(prev => ({ ...prev, type: item.id as any }))}
                                 className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border ${aiConfig.type === item.id ? 'bg-indigo-500 border-indigo-400 text-white shadow-lg shadow-indigo-500/20' : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'}`}
                              >
                                 {item.label}
                              </button>
                           ))}
                        </div>
                     </div>
                  </div>

                  {aiError && (
                    <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-xl flex items-center gap-3 text-red-400 text-xs font-bold">
                       <Trash2 className="w-4 h-4" />
                       {aiError}
                    </div>
                  )}
               </div>
            </div>

            {/* Questions List */}
            <div className="space-y-6">
              <AnimatePresence initial={false}>
                {form.questions.map((q) => (
                  <motion.div 
                    key={q.id}
                    layout
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    onClick={() => setActiveQuestionId(q.id)}
                    className={`glass-card rounded-[2rem] shadow-lg transition-all duration-500 relative overflow-hidden ${activeQuestionId === q.id ? `ring-2 ${currentTheme.split(' ')[3]} shadow-2xl scale-[1.02]` : 'hover:scale-[1.01] hover:shadow-xl'}`}
                  >
                    <div className="flex items-center justify-center p-3 text-slate-300 cursor-grab active:cursor-grabbing hover:text-indigo-400 transition-colors">
                      <GripVertical className="w-5 h-5" />
                    </div>

                    <div className="p-8 pt-0 space-y-6">
                      {activeQuestionId === q.id ? (
                        <div className="space-y-6">
                          <div className="flex flex-col md:flex-row gap-6">
                            <div className="flex-1 space-y-2">
                               <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pl-1">សំនួរ</label>
                               <input 
                                 type="text"
                                 value={q.title}
                                 onChange={(e) => updateQuestion(q.id, { title: e.target.value })}
                                 className="w-full bg-slate-50/50 px-6 py-4 rounded-2xl border border-slate-200 focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-50/50 outline-none transition-all font-medium text-lg"
                                 placeholder="តើសំណួររបស់អ្នកគឺជាអ្វី?"
                                 autoFocus
                               />
                            </div>
                            <div className="md:w-64 space-y-2">
                               <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pl-1">ប្រភេទចម្លើយ</label>
                               <select 
                                 value={q.type}
                                 onChange={(e) => updateQuestion(q.id, { type: e.target.value as QuestionType })}
                                 className="w-full bg-slate-50/50 px-6 py-4 rounded-2xl border border-slate-200 focus:ring-4 focus:ring-indigo-50/50 focus:border-indigo-500 outline-none text-slate-600 font-bold"
                               >
                                 <option value={QuestionType.MULTIPLE_CHOICE}>ជម្រើសរើសមួយ</option>
                                 <option value={QuestionType.CHECKBOXES}>ជម្រើសរើសច្រើន</option>
                                 <option value={QuestionType.SHORT_ANSWER}>ចម្លើយខ្លី</option>
                                 <option value={QuestionType.PARAGRAPH}>អត្ថបទវែង</option>
                                 <option value={QuestionType.HEADING}>ចំណងជើង និងការពិពណ៌នា</option>
                                 <option value={QuestionType.IMAGE}>រូបភាព</option>
                                 <option value={QuestionType.VIDEO}>វីដេអូ</option>
                                 <option value={QuestionType.SECTION}>ផ្នែកថ្មី (Section)</option>
                               </select>
                            </div>
                          </div>

                          {/* Media Inputs for Image/Video */}
                          {(q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) && (
                             <div className="space-y-4">
                                <div className="space-y-2">
                                   <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pl-1">Link URL ({q.type})</label>
                                   <input 
                                     type="text"
                                     value={q.mediaUrl || ''}
                                     onChange={(e) => updateQuestion(q.id, { mediaUrl: e.target.value })}
                                     className="w-full bg-slate-50 px-6 py-4 rounded-2xl border border-slate-200 outline-none transition-all font-mono text-sm"
                                     placeholder={q.type === QuestionType.IMAGE ? "ពាក្យភ្ជាប់រូបភាព (Direct URL)" : "Link វីដេអូ YouTube"}
                                   />
                                </div>
                                {q.mediaUrl && q.type === QuestionType.IMAGE && (
                                   <div className="rounded-2xl overflow-hidden border border-slate-100 shadow-inner bg-slate-50 max-h-[300px] flex items-center justify-center">
                                      <img src={q.mediaUrl} alt="Preview" className="max-w-full h-auto object-contain" />
                                   </div>
                                )}
                                {q.mediaUrl && q.type === QuestionType.VIDEO && (
                                   <div className="rounded-2xl overflow-hidden border border-slate-100 shadow-inner bg-slate-900 aspect-video flex items-center justify-center text-white/50 text-xs font-bold uppercase tracking-widest">
                                      <PlayCircle className="w-8 h-8 mr-2" /> YouTube Video Preview
                                   </div>
                                )}
                             </div>
                          )}

                          {/* Options Container */}
                          <div className="space-y-4 pt-2">
                            {(q.type === QuestionType.MULTIPLE_CHOICE || q.type === QuestionType.CHECKBOXES) ? (
                              <div className="space-y-3">
                                {q.options.map((opt) => (
                                  <div key={opt.id} className="flex items-center gap-4 group p-1">
                                    <button 
                                      onClick={() => setCorrectAnswer(q.id, opt.id)}
                                      className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${opt.isCorrect ? 'bg-green-500 border-green-500 text-white scale-110 shadow-lg shadow-green-100' : 'border-slate-200 hover:border-indigo-300'}`}
                                    >
                                      {opt.isCorrect && <CheckCircle2 className="w-4 h-4" />}
                                    </button>
                                    <input 
                                      type="text"
                                      value={opt.text}
                                      onChange={(e) => updateOption(q.id, opt.id, e.target.value)}
                                      className="flex-1 bg-transparent border-b-2 border-transparent focus:border-indigo-100 outline-none py-2 transition-all font-medium"
                                    />
                                    <button 
                                      onClick={() => removeOption(q.id, opt.id)}
                                      className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100"
                                    >
                                      <Trash2 className="w-5 h-5" />
                                    </button>
                                  </div>
                                ))}
                                <button 
                                  onClick={() => addOption(q.id)}
                                  className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-700 font-bold pl-10 py-3 mt-2 rounded-xl hover:bg-indigo-50/50 transition-all"
                                >
                                  <Plus className="w-4 h-4" />
                                  បន្ថែជម្រើសថ្មី
                                </button>
                              </div>
                            ) : q.type === QuestionType.SECTION ? (
                              <div className="h-1 bg-slate-100 w-full rounded-full my-8" />
                            ) : (
                              <div className="py-6 border-2 border-dashed border-slate-100 rounded-2xl text-slate-300 font-bold text-center uppercase tracking-widest text-xs">
                                {q.type === QuestionType.SHORT_ANSWER ? 'ការឆ្លើយខ្លី' : (q.type === QuestionType.PARAGRAPH ? 'ការឆ្លើយវែង' : 'មាតិកាមេឌៀ')}
                              </div>
                            )}
                          </div>

                          {/* Footer Settings */}
                          <div className="flex flex-wrap items-center justify-between pt-8 mt-4 border-t border-slate-50 gap-6">
                            <div className="flex items-center gap-4">
                              <button className="w-12 h-12 flex items-center justify-center rounded-2xl bg-slate-50 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all">
                                <ImageIcon className="w-5 h-5" />
                              </button>
                              <button 
                                onClick={() => duplicateQuestion(q.id)}
                                className="w-12 h-12 flex items-center justify-center rounded-2xl bg-slate-50 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all"
                                title="ថតចម្លងសំណួរ"
                              >
                                <Copy className="w-5 h-5" />
                              </button>
                            </div>
                            <div className="flex items-center gap-8">
                              {(q.type !== QuestionType.SECTION && q.type !== QuestionType.HEADING && q.type !== QuestionType.IMAGE && q.type !== QuestionType.VIDEO) && (
                                <>
                                  <div className="flex items-center gap-3">
                                    <span className="text-[10px] text-slate-400 uppercase font-black tracking-tighter">ពិន្ទុ</span>
                                    <input 
                                      type="number"
                                      value={q.points}
                                      onChange={(e) => updateQuestion(q.id, { points: parseInt(e.target.value) || 0 })}
                                      className="w-16 text-center bg-slate-50 border-2 border-slate-100 rounded-xl py-2 font-mono font-bold text-indigo-600 focus:border-indigo-200 outline-none"
                                    />
                                  </div>
                                  <label className="flex items-center gap-3 cursor-pointer group">
                                    <span className="text-xs font-bold text-slate-500 group-hover:text-indigo-600 transition-colors">ចាំបាច់</span>
                                    <div className="relative">
                                      <input 
                                        type="checkbox"
                                        checked={q.required}
                                        onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                                        className="sr-only peer"
                                      />
                                      <div className="w-11 h-6 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[4px] after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-500 shadow-inner"></div>
                                    </div>
                                  </label>
                                </>
                              )}
                              <div className="h-8 w-px bg-slate-100" />
                              <button 
                                onClick={() => removeQuestion(q.id)}
                                className="w-12 h-12 flex items-center justify-center rounded-2xl text-slate-300 hover:text-red-500 hover:bg-red-50 transition-all"
                              >
                                <Trash2 className="w-6 h-6" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4 pt-2">
                          {q.type === QuestionType.SECTION && (
                             <div className="py-8 bg-violet-600 text-white px-10 rounded-[2rem] shadow-xl shadow-violet-200">
                                <h3 className="text-3xl font-black">{q.title}</h3>
                             </div>
                          )}
                          {q.type === QuestionType.HEADING && (
                             <div className="py-8 bg-amber-50 border-2 border-amber-100 px-10 rounded-[2rem]">
                                <h3 className="text-3xl font-black text-amber-800 mb-2">{q.title}</h3>
                                <p className="text-amber-600/70 font-medium italic">ចំណងជើង និងការពិពណ៌នា</p>
                             </div>
                          )}
                          {(q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) && q.mediaUrl && (
                             <div className="rounded-[2rem] overflow-hidden border border-slate-100 mb-6 bg-slate-50 transition-all hover:scale-[1.01]">
                                {q.type === QuestionType.IMAGE ? (
                                   <img src={q.mediaUrl} alt="Visual" className="w-full h-auto max-h-[500px] object-cover" />
                                ) : (
                                   <div className="aspect-video w-full flex items-center justify-center bg-slate-900 text-white font-bold opacity-30">
                                      <PlayCircle className="w-8 h-8 mr-2" /> VIDEO Player Placeholder
                                   </div>
                                )}
                             </div>
                          )}
                          {(q.type !== QuestionType.SECTION && q.type !== QuestionType.HEADING && q.type !== QuestionType.IMAGE && q.type !== QuestionType.VIDEO) && (
                            <>
                              <h3 className="text-xl font-bold text-slate-800 leading-tight">
                                {q.title} {q.required && <span className="text-red-500 ml-1">*</span>}
                              </h3>
                              <div className="flex flex-wrap gap-3">
                                {q.options.map((opt) => (
                                  <div key={opt.id} className={`px-4 py-2 rounded-xl text-sm font-medium border transition-all ${opt.isCorrect ? 'bg-green-50 border-green-200 text-green-700 shadow-sm' : 'bg-slate-50 border-slate-100 text-slate-500'}`}>
                                    {opt.text}
                                  </div>
                                ))}
                                {(q.type === QuestionType.SHORT_ANSWER || q.type === QuestionType.PARAGRAPH) && (
                                    <div className="text-slate-300 italic text-sm">ចម្លើយបែបអត្ថបទ...</div>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            <div className="h-20" />
          </div>
        ) : activeTab === 'results' ? (
          <div className="space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
             {selectedSubmission ? (
                <div className="space-y-8">
                   <div className="flex items-center justify-between">
                      <button 
                        onClick={() => setSelectedSubmission(null)}
                        className="flex items-center gap-2 text-slate-500 hover:text-indigo-600 font-bold transition-all no-print"
                      >
                         <ArrowDownToLine className="w-5 h-5 rotate-90" />
                         ត្រឡប់ទៅបញ្ជីរួម
                      </button>
                      <div className="flex items-center gap-4">
                         <button 
                           onClick={() => window.print()}
                           className="flex items-center gap-2 bg-slate-100 text-slate-600 px-4 py-2 rounded-xl text-sm font-bold hover:bg-indigo-50 hover:text-indigo-600 transition-all no-print"
                         >
                            <Download className="w-4 h-4" />
                            បោះពុម្ពលទ្ធផល
                         </button>
                         <div className="text-right">
                            <h2 className="text-2xl font-black text-slate-800">{selectedSubmission.studentName}</h2>
                            <p className="text-slate-400 font-bold">ថ្នាក់: {selectedSubmission.studentGrade} | រយៈពេល: {selectedSubmission.time}</p>
                         </div>
                      </div>
                   </div>

                   <div className="glass-card rounded-[3rem] p-12 space-y-10">
                      {/* Standard Print Header */}
                      <div className="hidden print:block mb-10 text-center border-b-2 border-slate-900 pb-10">
                         <div className="flex justify-between items-start mb-10">
                            <div className="text-left">
                               <p className="font-black text-xs uppercase tracking-widest leading-loose">ព្រះរាជាណាចក្រកម្ពុជា</p>
                               <p className="font-black text-xs uppercase tracking-widest text-center">ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
                            </div>
                            <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center border-4 border-white shadow-sm">
                               <Sparkles className="w-10 h-10 text-indigo-600" />
                            </div>
                            <div className="text-right space-y-1">
                               <p className="font-black text-[10px] uppercase tracking-widest text-slate-400">លេខកូដវិញ្ញាសា</p>
                               <p className="font-mono font-black text-lg">#{form.id?.slice(0, 8).toUpperCase() || 'N/A'}</p>
                            </div>
                         </div>
                         
                         <div className="space-y-3">
                            <h1 className="text-4xl font-black text-slate-900 leading-tight">{form.title}</h1>
                            <p className="text-slate-500 font-bold italic text-lg">{form.description}</p>
                         </div>

                         <div className="mt-12 py-6 px-10 bg-slate-50 rounded-2xl border border-slate-100 flex justify-between items-center text-sm font-black text-slate-700">
                            <div className="flex gap-10">
                               <p>ឈ្មោះសិស្ស: <span className="underline decoration-dotted underline-offset-[6px] ml-1">{selectedSubmission.studentName}</span></p>
                               <p>ថ្នាក់: <span className="underline decoration-dotted underline-offset-[6px] ml-1">{selectedSubmission.studentGrade}</span></p>
                            </div>
                            <div className="flex gap-10">
                               <p>ពិន្ទុសរុប: <span className="text-indigo-600 ml-1">{selectedSubmission.score} / {selectedSubmission.total}</span></p>
                               <p>រយៈពេល: <span className="ml-1">{selectedSubmission.time}</span></p>
                            </div>
                         </div>
                         
                         <div className="mt-4 text-right">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">កាលបរិច្ឆេទប្រឡង: {new Date(selectedSubmission.date).toLocaleDateString('kh-KH')} {new Date(selectedSubmission.date).toLocaleTimeString('kh-KH')}</p>
                         </div>
                      </div>

                      <div className="flex items-center justify-between pb-8 border-b border-slate-100 print:hidden">
                         <div>
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">ពិន្ទុសរុប</p>
                            <p className="text-4xl font-black text-indigo-600">{selectedSubmission.score} / {selectedSubmission.total}</p>
                         </div>
                         <div className="text-right">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">កាលបរិច្ឆេទ</p>
                            <p className="text-lg font-bold text-slate-700">{new Date(selectedSubmission.date).toLocaleDateString('kh-KH')} {new Date(selectedSubmission.date).toLocaleTimeString('kh-KH')}</p>
                         </div>
                      </div>

                      <div className="space-y-8">
                         {form.questions.map((q, idx) => {
                            const studentAns = selectedSubmission.answers?.[q.id];
                            
                            if (q.type === QuestionType.SECTION) {
                               return (
                                  <div key={q.id} className="py-6 flex items-center gap-4">
                                     <div className="h-px bg-slate-200 flex-grow" />
                                     <span className="text-slate-400 font-black uppercase tracking-widest text-[10px]">ផ្នែក: {q.title}</span>
                                     <div className="h-px bg-slate-200 flex-grow" />
                                  </div>
                               );
                            }

                            if (q.type === QuestionType.HEADING) {
                               return (
                                  <div key={q.id} className="bg-slate-50 p-8 rounded-3xl border border-slate-100">
                                     <h3 className="text-xl font-black text-slate-800 mb-2">{q.title}</h3>
                                     <p className="text-slate-500 font-medium">{q.mediaUrl}</p>
                                  </div>
                               );
                            }

                            if (q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) {
                               return (
                                  <div key={q.id} className="rounded-3xl overflow-hidden border border-slate-100 bg-slate-50 p-4">
                                     {q.type === QuestionType.IMAGE ? (
                                        <img src={q.mediaUrl} alt="Content" className="w-full h-auto max-h-[400px] object-contain rounded-2xl mx-auto" />
                                     ) : (
                                        <div className="aspect-video bg-slate-900 rounded-2xl flex items-center justify-center text-white italic text-xs">Video Content: {q.mediaUrl}</div>
                                     )}
                                     <p className="mt-3 text-center text-slate-400 font-bold text-xs">{q.title}</p>
                                  </div>
                               );
                            }

                            const correctOptions = q.options.filter(o => o.isCorrect);
                            const correctOptionIds = correctOptions.map(o => o.id);
                            
                            let isCorrect = false;
                            if (q.type === QuestionType.MULTIPLE_CHOICE) {
                               isCorrect = studentAns === correctOptionIds[0];
                            } else if (q.type === QuestionType.CHECKBOXES) {
                               const selectedIds = Array.isArray(studentAns) ? studentAns : [];
                               isCorrect = correctOptionIds.length === selectedIds.length && 
                                           correctOptionIds.every(id => selectedIds.includes(id));
                            } else {
                               isCorrect = studentAns && studentAns.trim().length > 0;
                            }

                            const isSubjective = q.type === QuestionType.SHORT_ANSWER || q.type === QuestionType.PARAGRAPH;

                            return (
                               <div key={q.id} className={`question-item p-8 rounded-3xl border-2 transition-all ${isSubjective ? 'bg-slate-50 border-slate-100' : (isCorrect ? 'bg-green-50/50 border-green-200' : 'bg-red-50/50 border-red-200')} mb-6`}>
                                  <div className="flex justify-between items-start gap-4 mb-4">
                                     <div className="space-y-1">
                                        <h4 className="font-bold text-slate-800 leading-relaxed">
                                           <span className="text-indigo-600 mr-2">{idx + 1}.</span> {q.title}
                                        </h4>
                                        {q.mediaUrl && q.type !== QuestionType.IMAGE && q.type !== QuestionType.VIDEO && (
                                           <p className="text-xs text-slate-400">{q.mediaUrl}</p>
                                        )}
                                     </div>
                                     {!isSubjective && (
                                        <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${isCorrect ? 'bg-green-500 text-white' : 'bg-red-500 text-white'}`}>
                                           {isCorrect ? 'ត្រឹមត្រូវ' : 'មិនត្រឹមត្រូវ'}
                                        </span>
                                     )}
                                  </div>
                                  
                                  <div className="space-y-4">
                                     <div>
                                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">ចម្លើយរបស់សិស្ស:</p>
                                        <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm min-h-[50px] flex items-center">
                                           {isSubjective ? (
                                              <p className="text-slate-700 font-medium whitespace-pre-wrap">{studentAns || <span className="text-slate-300 italic">មិនបានឆ្លើយ</span>}</p>
                                           ) : (
                                              <div className="flex flex-wrap gap-2">
                                                 {q.options.filter(o => q.type === QuestionType.MULTIPLE_CHOICE ? o.id === studentAns : (studentAns || []).includes(o.id)).map(o => (
                                                    <span key={o.id} className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-lg text-sm font-bold border border-indigo-100">{o.text}</span>
                                                 ))}
                                                 {(!studentAns || (Array.isArray(studentAns) && studentAns.length === 0)) && (
                                                    <span className="text-slate-300 italic text-sm">មិនបានជ្រើសរើស</span>
                                                 )}
                                              </div>
                                           )}
                                        </div>
                                     </div>

                                     {!isSubjective && (
                                        <div className="pt-4 border-t border-slate-100/50">
                                           <p className="text-[10px] font-black text-green-600 uppercase tracking-widest mb-2">ចម្លើយត្រឹមត្រូវ:</p>
                                           <div className="flex flex-wrap gap-2">
                                              {correctOptions.map(o => (
                                                 <span key={o.id} className={`px-3 py-1 rounded-lg text-sm font-bold shadow-sm ${o.id === studentAns || (Array.isArray(studentAns) && studentAns.includes(o.id)) ? 'bg-green-500 text-white' : 'bg-green-100 text-green-700'}`}>{o.text}</span>
                                              ))}
                                           </div>
                                        </div>
                                     )}
                                  </div>
                               </div>
                            );
                         })}
                      </div>
                   </div>
                </div>
             ) : (
                <>
                <div className="glass-card rounded-[3rem] p-12 space-y-8">
                <div className="flex justify-between items-center">
                   <h2 className="text-3xl font-black text-slate-800">សេចក្តីសង្ខេបនៃលទ្ធផល</h2>
                   <div className="text-right">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">អ្នកចូលរួមសរុប</p>
                      <p className="text-2xl font-black text-indigo-600">{submissions.length} នាក់</p>
                   </div>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                   <div className="bg-indigo-50/50 p-8 rounded-3xl border border-indigo-100 text-center">
                      <p className="text-xs font-bold text-indigo-400 uppercase tracking-widest mb-2">មធ្យមភាគពិន្ទុ</p>
                      <p className="text-4xl font-black text-indigo-600">
                        {submissions.length > 0 
                          ? (submissions.reduce((acc, s) => acc + s.score, 0) / submissions.length).toFixed(1)
                          : '0.0'}
                      </p>
                   </div>
                   <div className="bg-emerald-50/50 p-8 rounded-3xl border border-emerald-100 text-center">
                      <p className="text-xs font-bold text-emerald-400 uppercase tracking-widest mb-2">ខ្ពស់បំផុត</p>
                      <p className="text-4xl font-black text-emerald-600">
                        {submissions.length > 0 ? Math.max(...submissions.map(s => s.score)) : '0'}
                      </p>
                   </div>
                   <div className="bg-rose-50/50 p-8 rounded-3xl border border-rose-100 text-center">
                      <p className="text-xs font-bold text-rose-400 uppercase tracking-widest mb-2">ទាបបំផុត</p>
                      <p className="text-4xl font-black text-rose-600">
                        {submissions.length > 0 ? Math.min(...submissions.map(s => s.score)) : '0'}
                      </p>
                   </div>
                </div>
             </div>

             <div className="glass-card rounded-[3rem] overflow-hidden">
                <div className="p-10 border-b border-slate-100 bg-slate-50/50 text-center">
                   <h3 className="text-xl font-bold text-slate-800">បញ្ជីឈ្មោះសិស្ស និងពិន្ទុ</h3>
                </div>
                <div className="overflow-x-auto">
                   <table className="w-full text-left">
                      <thead>
                         <tr className="border-b border-slate-50 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                            <th className="px-10 py-6">ឈ្មោះសិស្ស</th>
                            <th className="px-6 py-6 text-center">ថ្នាក់</th>
                            <th className="px-6 py-6 text-center">ពិន្ទុទទួលបាន</th>
                            <th className="px-6 py-6 text-center">រយៈពេលប្រើ</th>
                            <th className="px-10 py-6 text-right">កាលបរិច្ឆេទ</th>
                         </tr>
                      </thead>
                      <tbody>
                         {submissions.map((sub) => (
                            <tr 
                              key={sub.id} 
                              className="border-b border-slate-50 hover:bg-indigo-50/30 transition-colors cursor-pointer group"
                              onClick={() => setSelectedSubmission(sub)}
                            >
                               <td className="px-10 py-6 font-bold text-slate-700 group-hover:text-indigo-600 flex items-center gap-3">
                                  {sub.studentName}
                                  <Eye className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-all text-indigo-400" />
                               </td>
                               <td className="px-6 py-6 text-center font-bold text-slate-600">{sub.studentGrade || 'N/A'}</td>
                               <td className="px-6 py-6 text-center font-mono font-black text-indigo-600">{sub.score} / {sub.total}</td>
                               <td className="px-6 py-6 text-center text-slate-500 font-medium">{sub.time}</td>
                               <td className="px-10 py-6 text-right">
                                  <span className="text-slate-400 text-[10px] font-bold uppercase">{new Date(sub.date).toLocaleDateString('kh-KH')}</span>
                               </td>
                            </tr>
                         ))}
                      </tbody>
                   </table>
                   {submissions.length === 0 && (
                     <div className="py-20 text-center space-y-4">
                        <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto">
                           <FileText className="w-8 h-8 text-slate-200" />
                        </div>
                        <p className="text-slate-300 font-bold">មិនទាន់មានលទ្ធផលនៅឡើយទេ</p>
                     </div>
                   )}
                </div>
             </div>
             
             <div className="flex flex-col items-center gap-4 py-12">
                <p className="text-slate-400 text-sm font-medium">រៀបរៀងដោយ វ៉ែន ដាវីដ</p>
             </div>
                </>
             )}
          </div>
        ) : activeTab === 'export' ? (
           <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="glass-card rounded-[3rem] p-12 md:p-20 text-center space-y-10">
                 <div className="w-32 h-32 bg-indigo-50 rounded-full flex items-center justify-center mx-auto text-indigo-600">
                    <Download className="w-16 h-16" />
                 </div>
                 <div className="space-y-4 max-w-md mx-auto">
                    <h2 className="text-3xl font-black text-slate-800">នាំចេញទិន្នន័យ</h2>
                    <p className="text-slate-500 font-medium leading-relaxed">
                       ទាញយកលទ្ធផលប្រឡងរបស់សិស្សជាឯកសារ Excel ដើម្បីគ្រប់គ្រងទិន្នន័យបានយ៉ាងងាយស្រួល។ សម្រាប់ការបោះពុម្ព (Print) ឬរក្សាទុកជា PDF សិស្សម្នាក់ៗ សូមប្រើមុខងារនៅក្នុងបញ្ជីលទ្ធផល។
                    </p>
                 </div>
                 
                 <div className="max-w-md mx-auto text-center">
                    <button 
                      onClick={exportToExcel}
                      className="w-full group p-10 bg-emerald-50 rounded-[2.5rem] border-2 border-emerald-100 hover:border-emerald-500 hover:bg-white transition-all text-center space-y-6 active:scale-95"
                    >
                       <div className="w-20 h-20 bg-emerald-500 text-white rounded-2xl flex items-center justify-center mx-auto shadow-xl shadow-emerald-100 group-hover:scale-110 transition-transform">
                          <FileSpreadsheet className="w-10 h-10" />
                       </div>
                       <div className="space-y-2">
                          <h3 className="text-2xl font-black text-slate-800">Excel (.xlsx)</h3>
                          <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mt-1">រចនាប័ទ្មស្តង់ដារ និងគាំទ្រអក្សរខ្មែរ</p>
                       </div>
                    </button>
                 </div>
              </div>
              
              <div className="p-10 bg-indigo-50 rounded-3xl border-2 border-indigo-100 flex items-start gap-6">
                 <div className="w-12 h-12 bg-indigo-100 rounded-2xl flex items-center justify-center shrink-0">
                    <Sparkles className="w-6 h-6 text-indigo-600" />
                 </div>
                 <div className="space-y-2">
                    <h4 className="font-black text-indigo-800 text-lg">ព័ត៌មានបន្ថែម</h4>
                    <p className="text-indigo-700/70 font-medium text-sm leading-relaxed">
                       ឯកសារដែលនាំចេញនឹងរួមមានឈ្មោះសិស្ស ថ្នាក់ ពិន្ទុ រយៈពេលដែលបានប្រើ និងកាលបរិច្ឆេទប្រឡង។ ការប្រើប្រាស់ Excel ត្រូវបានណែនាំសម្រាប់ការគ្រប់គ្រងទិន្នន័យដែលមានអក្សរខ្មែរ។
                    </p>
                 </div>
              </div>
           </div>
        ) : activeTab === 'management' ? (
           <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="glass-card rounded-[3rem] p-12 md:p-20 text-center space-y-10">
                 <div className="w-32 h-32 bg-red-50 rounded-full flex items-center justify-center mx-auto text-red-500">
                    <Trash2 className="w-16 h-16" />
                 </div>
                 <div className="space-y-4 max-w-md mx-auto">
                    <h2 className="text-3xl font-black text-slate-800">សម្អាតទិន្នន័យទាំងអស់</h2>
                    <p className="text-slate-500 font-medium leading-relaxed">
                       តើអ្នកពិតជាចង់លុបទិន្នន័យសិស្សទាំងអស់មែនទេ? សកម្មភាពនេះនឹងលុបឈ្មោះសិស្ស ថ្នាក់ ពិន្ទុ និងព័ត៌មានពាក់ព័ន្ធទាំងអស់ជារៀងរហូត។
                    </p>
                 </div>
                 
                 <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                    <button 
                      onClick={() => clearSubmissions(true)}
                      className="w-full sm:w-auto px-12 py-5 bg-red-600 text-white rounded-2xl font-black shadow-xl shadow-red-200 hover:bg-red-700 transition-all active:scale-95 flex items-center justify-center gap-3"
                    >
                       <Trash2 className="w-6 h-6" />
                       បោសសម្អាតទិន្នន័យឥឡូវនេះ
                    </button>
                    <button 
                      onClick={() => setActiveTab('results')}
                      className="w-full sm:w-auto px-12 py-5 bg-slate-100 text-slate-600 rounded-2xl font-black hover:bg-slate-200 transition-all active:scale-95"
                    >
                       បោះបង់
                    </button>
                 </div>
              </div>
              
              <div className="p-10 bg-amber-50 rounded-3xl border-2 border-amber-100 flex items-start gap-6">
                 <div className="w-12 h-12 bg-amber-100 rounded-2xl flex items-center justify-center shrink-0">
                    <Sparkles className="w-6 h-6 text-amber-600" />
                 </div>
                 <div className="space-y-2">
                    <h4 className="font-black text-amber-800 text-lg">សម្គាល់</h4>
                    <p className="text-amber-700/70 font-medium text-sm leading-relaxed">
                       ការសម្អាតទិន្នន័យនេះមិនប៉ះពាល់ដល់សំណួរ ឬការកំណត់វិញ្ញាសារបស់អ្នកនោះទេ។ វាគ្រាន់តែលុបចោលនូវរាល់ការបញ្ជូនចម្លើយរបស់សិស្សតែប៉ុណ្ណោះ។
                    </p>
                 </div>
              </div>
           </div>
        ) : activeTab === 'settings' ? (
          <div className="space-y-6">
             <div className="glass-card rounded-[2rem] p-10 space-y-8">
                <h2 className="text-2xl font-black text-slate-800">ការកំណត់វិញ្ញាសា</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                   <div className="space-y-4">
                       <label className="block text-sm font-bold text-slate-500 uppercase tracking-widest">រចនាប័ទ្មពណ៌</label>
                       <div className="flex gap-4">
                          {Object.keys(themeColors).map((t) => (
                             <button 
                                key={t}
                                onClick={() => setForm(prev => ({ ...prev, settings: { ...prev.settings, themeColor: t as any }}))}
                                className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${form.settings.themeColor === t ? 'ring-4 ring-offset-4 ring-slate-200' : 'scale-90 opacity-60'}`}
                                style={{ background: `linear-gradient(to top right, var(--color-${t}-600), var(--color-${t}-400))` }}
                             >
                                {form.settings.themeColor === t && <CheckCircle2 className="w-6 h-6 text-white" />}
                             </button>
                          ))}
                       </div>
                    </div>

                    <div className="space-y-4">
                       <label className="block text-sm font-bold text-slate-500 uppercase tracking-widest">រយៈពេលប្រឡង (នាទី)</label>
                       <input 
                         type="number"
                         value={form.settings.durationMinutes}
                         onChange={(e) => setForm(prev => ({ ...prev, settings: { ...prev.settings, durationMinutes: parseInt(e.target.value) || 0 }}))}
                         className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 font-bold text-slate-700 focus:border-indigo-500 outline-none"
                       />
                    </div>

                    <div className="flex items-center justify-between p-7 bg-slate-50/50 rounded-[2rem] border-2 border-slate-100/50 transition-all hover:bg-white hover:border-indigo-100 group">
                       <div className="space-y-1">
                          <h4 className="font-black text-slate-800 tracking-tight">ច្របល់សំណួរ</h4>
                          <p className="text-xs text-slate-400 font-medium">បង្ហាញសំណួរក្នុងលំដាប់ចៃដន្យសម្រាប់សិស្សម្នាក់ៗ</p>
                       </div>
                       <button 
                         onClick={() => setForm(prev => ({ ...prev, settings: { ...prev.settings, shuffleQuestions: !prev.settings.shuffleQuestions }}))}
                         className={`w-14 h-8 rounded-full transition-all relative ${form.settings.shuffleQuestions ? 'bg-indigo-600' : 'bg-slate-200'}`}
                       >
                          <div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-all shadow-sm ${form.settings.shuffleQuestions ? 'left-7' : 'left-1'}`} />
                       </button>
                    </div>

                    <div className="flex items-center justify-between p-7 bg-slate-50/50 rounded-[2rem] border-2 border-slate-100/50 transition-all hover:bg-white hover:border-indigo-100 group">
                       <div className="space-y-1">
                          <h4 className="font-black text-slate-800 tracking-tight">បង្ហាញលទ្ធផលភ្លាមៗ</h4>
                          <p className="text-xs text-slate-400 font-medium">អនុញ្ញាតឱ្យសិស្សឃើញពិន្ទុភ្លាមៗបន្ទាប់ពីបញ្ជូន</p>
                       </div>
                       <button 
                         onClick={() => setForm(prev => ({ ...prev, settings: { ...prev.settings, showResultsImmediately: !prev.settings.showResultsImmediately }}))}
                         className={`w-14 h-8 rounded-full transition-all relative ${form.settings.showResultsImmediately ? 'bg-indigo-600' : 'bg-slate-200'}`}
                       >
                          <div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-all shadow-sm ${form.settings.showResultsImmediately ? 'left-7' : 'left-1'}`} />
                       </button>
                    </div>

                    <div className="flex items-center justify-between p-7 bg-slate-50/50 rounded-[2rem] border-2 border-slate-100/50 transition-all hover:bg-white hover:border-indigo-100 group">
                       <div className="space-y-1">
                          <h4 className="font-black text-slate-800 tracking-tight">បង្ហាញចម្លើយត្រូវ/ខុស</h4>
                          <p className="text-xs text-slate-400 font-medium">អនុញ្ញាតឱ្យសិស្សពិនិត្យមើលចម្លើយត្រូវ និងខុស</p>
                       </div>
                       <button 
                         onClick={() => setForm(prev => ({ ...prev, settings: { ...prev.settings, showCorrectAnswers: !prev.settings.showCorrectAnswers }}))}
                         className={`w-14 h-8 rounded-full transition-all relative ${form.settings.showCorrectAnswers ? 'bg-indigo-600' : 'bg-slate-200'}`}
                       >
                          <div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-all shadow-sm ${form.settings.showCorrectAnswers ? 'left-7' : 'left-1'}`} />
                       </button>
                    </div>

                    <div className="flex items-center justify-between p-7 bg-slate-50/50 rounded-[2rem] border-2 border-slate-100/50 transition-all hover:bg-white hover:border-indigo-100 group">
                       <div className="space-y-1">
                          <h4 className="font-black text-slate-800 tracking-tight">បញ្ជូនស្វ័យប្រវត្ត</h4>
                          <p className="text-xs text-slate-400 font-medium">បញ្ជូនវិញ្ញាសាដោយស្វ័យប្រវត្តិ នៅពេលអស់ម៉ោងកំណត់</p>
                       </div>
                       <button 
                         onClick={() => setForm(prev => ({ ...prev, settings: { ...prev.settings, autoSubmitOnTimeout: !prev.settings.autoSubmitOnTimeout }}))}
                         className={`w-14 h-8 rounded-full transition-all relative ${form.settings.autoSubmitOnTimeout ? 'bg-indigo-600' : 'bg-slate-200'}`}
                       >
                          <div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-all shadow-sm ${form.settings.autoSubmitOnTimeout ? 'left-7' : 'left-1'}`} />
                       </button>
                    </div>
                 </div>
              </div>
           </div>
        ) : (
          <div className="space-y-12 pb-20">
             {!startTime ? (
                <div className="bg-white rounded-[3rem] shadow-2xl shadow-slate-200/50 p-12 md:p-20 space-y-12 text-center animate-in zoom-in-95 duration-500 relative overflow-hidden">
                   <div className="absolute top-0 left-0 w-full h-3 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-600" />
                   <div className="space-y-6">
                      <div className="w-24 h-24 bg-indigo-50 rounded-full flex items-center justify-center mx-auto mb-6">
                          <FileText className="w-10 h-10 text-indigo-600" />
                      </div>
                      <div className="space-y-4">
                         <h2 className="text-4xl md:text-5xl font-black text-slate-900 font-serif leading-tight">{form.title}</h2>
                         <p className="text-slate-400 font-bold uppercase tracking-[0.2em] text-xs">វិញ្ញាសាដែលត្រូវបានរៀបចំយ៉ាងស្ដង់ដា</p>
                      </div>
                   </div>

                   <div className="max-w-md mx-auto space-y-8 bg-slate-50 p-10 rounded-[2.5rem] border border-slate-100">
                      <div className="space-y-2 text-left mb-6">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">ព័ត៌មានអត្តសញ្ញាណសិស្ស</label>
                        <div className="space-y-4">
                          <div className="relative">
                            <input 
                              type="text"
                              value={studentName}
                              onChange={(e) => setStudentName(e.target.value)}
                              placeholder="បញ្ចូលឈ្មោះពេញរបស់អ្នក..."
                              className="w-full bg-white border-2 border-slate-100 rounded-2xl px-6 py-5 text-lg font-black text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50/50 transition-all"
                            />
                          </div>
                          <div className="relative">
                            <input 
                              type="text"
                              value={studentGrade}
                              onChange={(e) => setStudentGrade(e.target.value)}
                              placeholder="ឧទាហរណ៍: ១២អា"
                              className="w-full bg-white border-2 border-slate-100 rounded-2xl px-6 py-5 text-lg font-black text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50/50 transition-all"
                            />
                            <div className="absolute right-6 top-1/2 -translate-y-1/2 text-slate-300 font-bold text-xs uppercase tracking-widest hidden sm:block">ថ្នាក់រៀន</div>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4 py-6 border-t border-b border-slate-200/60 my-6">
                        <div className="text-center">
                          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">ចំនួនសំណួរ</p>
                          <p className="text-xl font-black text-slate-800">{form.questions.filter(q => q.type !== QuestionType.SECTION && q.type !== QuestionType.HEADING && q.type !== QuestionType.IMAGE && q.type !== QuestionType.VIDEO).length}</p>
                        </div>
                        <div className="text-center">
                          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">រយៈពេល</p>
                          <p className="text-xl font-black text-slate-800">{form.settings.durationMinutes} នាទី</p>
                        </div>
                      </div>

                      <button 
                        onClick={() => {
                          if (studentName.trim() && studentGrade.trim()) {
                            setStartTime(Date.now());
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        disabled={!studentName.trim() || !studentGrade.trim()}
                        className="w-full bg-indigo-600 text-white rounded-2xl py-6 text-xl font-black shadow-2xl shadow-indigo-200 hover:bg-slate-900 transition-all active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
                      >
                         ចាប់ផ្តើមប្រឡង
                      </button>
                   </div>

                   <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pt-8 border-t border-slate-50">
                      រៀបចំដោយពុម្ពគំរូស្ដង់ដា ExamLab Professional
                   </p>
                </div>
             ) : isExamSubmitted ? (
                <div className="bg-white rounded-[3rem] shadow-2xl p-12 md:p-20 space-y-10 text-center animate-in bounce-in duration-700">
                   <div className="w-32 h-32 bg-emerald-50 rounded-full flex items-center justify-center mx-auto">
                       <CheckCircle2 className="w-16 h-16 text-emerald-500" />
                   </div>
                   <div className="space-y-4">
                      <h2 className="text-4xl font-black text-slate-800">អបអរសាទរ! {studentName}</h2>
                      <p className="text-emerald-500 text-xl font-black uppercase tracking-[0.2em]">អ្នកបានបញ្ជូនវិញ្ញាសារួចរាល់</p>
                   </div>
                   <div className="p-10 bg-slate-50 rounded-[2.5rem] border border-slate-100 max-w-md mx-auto">
                      {form.settings.showResultsImmediately ? (
                        <>
                          <p className="text-slate-400 font-black text-xs uppercase tracking-widest mb-2">ពិន្ទុរបស់អ្នកគឺ</p>
                          <div className="text-5xl font-black text-indigo-600 mb-6">{currentScore?.score} / {currentScore?.total}</div>
                        </>
                      ) : (
                        <div className="py-8">
                           <div className="w-12 h-12 bg-indigo-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                              <FileText className="w-6 h-6 text-indigo-600" />
                           </div>
                           <p className="text-slate-600 font-bold text-lg">លទ្ធផលនឹងត្រូវប្រកាសជូននៅពេលក្រោយ</p>
                        </div>
                      )}
                      <div className="flex items-center justify-center gap-4 text-slate-500 font-bold">
                        <Calendar className="w-5 h-5 text-indigo-400" />
                        <span>{new Date().toLocaleDateString('km-KH')}</span>
                      </div>
                   </div>

                   {form.settings.showCorrectAnswers && (
                     <div className="mt-12 text-left space-y-8 max-w-2xl mx-auto px-4">
                        <div className="flex items-center gap-4 mb-8">
                           <div className="h-px flex-1 bg-slate-200" />
                           <h3 className="text-xl font-black text-slate-400 uppercase tracking-widest">ពិនិត្យចម្លើយឡើងវិញ</h3>
                           <div className="h-px flex-1 bg-slate-200" />
                        </div>
                        
                        {form.questions.map((q, idx) => {
                          if (q.type === QuestionType.SECTION || q.type === QuestionType.HEADING || q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) return null;
                          
                          const answer = previewAnswers[q.id];
                          const correctOptions = q.options.filter(o => o.isCorrect);
                          const isCorrect = q.type === QuestionType.MULTIPLE_CHOICE 
                            ? q.options.find(o => o.id === answer)?.isCorrect
                            : (q.type === QuestionType.CHECKBOXES 
                               ? (correctOptions.length === (Array.isArray(answer) ? answer.length : 0) && correctOptions.every(o => (answer || []).includes(o.id)))
                               : false);

                          return (
                            <div key={q.id} className="bg-slate-50 rounded-3xl p-8 border border-slate-100 space-y-4">
                               <div className="flex justify-between items-start gap-4">
                                  <h4 className="font-bold text-slate-800 leading-tight">
                                    <span className="text-slate-400 mr-2">{idx + 1}.</span> {q.title}
                                  </h4>
                                  {isCorrect ? (
                                    <div className="shrink-0 bg-emerald-100 text-emerald-600 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">ត្រឹមត្រូវ</div>
                                  ) : (
                                    <div className="shrink-0 bg-red-100 text-red-600 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">មិនត្រឹមត្រូវ</div>
                                  )}
                               </div>

                               <div className="space-y-2">
                                  <div className="text-xs font-bold text-slate-400 uppercase tracking-widest">ចម្លើយរបស់អ្នក:</div>
                                  <div className={`p-4 rounded-xl border font-bold ${isCorrect ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-red-50 border-red-100 text-red-700'}`}>
                                     {q.type === QuestionType.MULTIPLE_CHOICE || q.type === QuestionType.CHECKBOXES ? (
                                       q.options.filter(o => q.type === QuestionType.MULTIPLE_CHOICE ? o.id === answer : (answer || []).includes(o.id)).map(o => o.text).join(', ') || 'គ្មានចម្លើយ'
                                     ) : (answer || 'គ្មានចម្លើយ')}
                                  </div>
                               </div>

                               {!isCorrect && (
                                 <div className="space-y-2">
                                    <div className="text-xs font-bold text-slate-400 uppercase tracking-widest">ចម្លើយដែលត្រឹមត្រូវ:</div>
                                    <div className="p-4 rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700 font-bold">
                                       {correctOptions.map(o => o.text).join(', ')}
                                    </div>
                                 </div>
                               )}
                            </div>
                          );
                        })}
                     </div>
                   )}
                </div>
             ) : (
                <div className="space-y-12">
                    <div className="bg-white rounded-[3rem] shadow-2xl shadow-slate-200/40 p-12 md:p-16 space-y-6 relative overflow-hidden border border-slate-100">
                        <div className={`absolute top-0 left-0 w-full h-2 bg-gradient-to-r ${currentTheme.split(' ')[0]} ${currentTheme.split(' ')[1]}`} />
                        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                           <div className="space-y-2">
                              <h1 className="text-4xl font-black text-slate-900 font-serif leading-tight">{form.title}</h1>
                              <p className="text-slate-500 text-lg leading-relaxed font-medium max-w-2xl">{form.description}</p>
                           </div>
                           <div className="bg-slate-50 p-6 rounded-3xl border border-slate-100 flex flex-row md:flex-col gap-4 min-w-[140px] text-center">
                              <div className="flex-1">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">ពិន្ទុសរុប</p>
                                <p className="text-2xl font-black text-indigo-600">{form.questions.reduce((acc, q) => acc + q.points, 0)}</p>
                              </div>
                              <div className="w-px h-10 bg-slate-200 md:w-full md:h-px" />
                              <div className="flex-1">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">សំណួរ</p>
                                <p className="text-2xl font-black text-slate-800">{form.questions.filter(q => q.type !== QuestionType.SECTION && q.type !== QuestionType.HEADING && q.type !== QuestionType.IMAGE && q.type !== QuestionType.VIDEO).length}</p>
                              </div>
                           </div>
                        </div>
                    </div>

                    {(shuffledQuestions.length > 0 ? shuffledQuestions : form.questions).map((q, idx) => {
                       const isInformational = q.type === QuestionType.SECTION || q.type === QuestionType.HEADING || q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO;
                       const qIndex = (shuffledQuestions.length > 0 ? shuffledQuestions : form.questions).filter((prevQ, i) => i < idx && prevQ.type !== QuestionType.SECTION && prevQ.type !== QuestionType.HEADING && prevQ.type !== QuestionType.IMAGE && prevQ.type !== QuestionType.VIDEO).length + 1;

                       return (
                         <motion.div 
                           key={q.id} 
                           initial={{ opacity: 0, y: 20 }}
                           whileInView={{ opacity: 1, y: 0 }}
                           viewport={{ once: true, margin: "-100px" }}
                           className={`rounded-[2.5rem] shadow-xl shadow-slate-200/30 overflow-hidden transition-all duration-500 ${isInformational ? '' : 'bg-white p-10 md:p-14 border border-slate-100'}`}
                         >
                            {q.type === QuestionType.SECTION && (
                               <div className="bg-slate-900 text-white p-12 rounded-[3.5rem] shadow-2xl relative overflow-hidden">
                                  <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 blur-[100px] -mr-32 -mt-32 rounded-full" />
                                  <div className="relative z-10 flex items-center justify-between">
                                     <div className="space-y-3">
                                        <p className="text-indigo-400 font-black uppercase tracking-[0.4em] text-[10px]">ផ្នែកថ្មី</p>
                                        <h2 className="text-4xl md:text-5xl font-black leading-tight">{q.title}</h2>
                                     </div>
                                     <div className="hidden md:flex w-20 h-20 bg-white/10 rounded-3xl items-center justify-center backdrop-blur-md border border-white/10">
                                        <Layers className="w-10 h-10" />
                                     </div>
                                  </div>
                               </div>
                            )}

                            {q.type === QuestionType.HEADING && (
                               <div className="bg-white border-2 border-slate-100 p-12 rounded-[3.5rem] shadow-xl shadow-slate-100/50">
                                  <div className="flex items-start gap-8">
                                     <div className="w-14 h-14 bg-indigo-50 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
                                        <TypeIcon className="w-7 h-7 text-indigo-600" />
                                     </div>
                                     <div className="space-y-4">
                                        <h3 className="text-3xl font-black text-slate-800 leading-tight">{q.title}</h3>
                                        <div className="h-1.5 w-20 bg-indigo-600 rounded-full" />
                                     </div>
                                  </div>
                                </div>
                            )}

                            {(q.type === QuestionType.IMAGE || q.type === QuestionType.VIDEO) && q.mediaUrl && (
                                 <div className="w-full rounded-[3.5rem] overflow-hidden shadow-2xl border-8 border-white bg-slate-50 group relative">
                                   {q.type === QuestionType.IMAGE ? (
                                      <img src={q.mediaUrl} alt="Content" className="w-full h-auto max-h-[800px] object-cover transition-transform duration-1000 group-hover:scale-110" />
                                   ) : (
                                      <div 
                                        onClick={() => window.open(q.mediaUrl, '_blank')}
                                        className="aspect-video w-full flex flex-col items-center justify-center bg-slate-900 text-white font-bold cursor-pointer relative group/video"
                                      >
                                         <div className="absolute inset-0 bg-indigo-600/20 group-hover/video:bg-indigo-600/10 transition-colors" />
                                         <div className="z-10 flex flex-col items-center">
                                            <div className="w-24 h-24 bg-white/10 rounded-full flex items-center justify-center backdrop-blur-xl border border-white/20 mb-6 group-hover/video:scale-110 transition-transform duration-500 shadow-2xl">
                                               <PlayCircle className="w-12 h-12 text-white" />
                                            </div>
                                            <span className="uppercase tracking-[0.5em] text-[10px] font-black text-white/80">មាតិកាវីដេអូ</span>
                                         </div>
                                      </div>
                                   )}
                                   {q.title && (
                                     <div className="absolute bottom-0 left-0 w-full p-8 bg-gradient-to-t from-black/60 to-transparent text-white font-black text-xl backdrop-blur-sm">
                                        {q.title}
                                     </div>
                                   )}
                                 </div>
                            )}

                            {!isInformational && (
                               <div className="space-y-8">
                                  <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                                     <div className="space-y-2">
                                        <div className="flex items-center gap-3">
                                           <span className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-indigo-100">
                                              {qIndex}
                                           </span>
                                           <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest">លេខរៀងសំណួរ</span>
                                        </div>
                                        <h3 className="text-2xl font-black text-slate-800 leading-tight">
                                            {q.title} {q.required && <span className="text-red-500">*</span>}
                                        </h3>
                                     </div>
                                     <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 rounded-xl border border-slate-100 shrink-0">
                                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">ពិន្ទុ:</span>
                                        <span className="text-sm font-black text-indigo-600">{q.points}</span>
                                     </div>
                                  </div>
                                  
                                  <div className="space-y-4">
                                    {(q.type === QuestionType.MULTIPLE_CHOICE || q.type === QuestionType.CHECKBOXES) ? (
                                      <div className="grid grid-cols-1 gap-4">
                                        {q.options.map((option) => {
                                          const isSelected = q.type === QuestionType.MULTIPLE_CHOICE 
                                            ? previewAnswers[q.id] === option.id 
                                            : (previewAnswers[q.id] || []).includes(option.id);

                                          return (
                                            <button
                                              key={option.id}
                                              onClick={() => {
                                                if (q.type === QuestionType.MULTIPLE_CHOICE) {
                                                  setPreviewAnswers(prev => ({ ...prev, [q.id]: option.id }));
                                                } else {
                                                  const currentAnswers = Array.isArray(previewAnswers[q.id]) ? previewAnswers[q.id] : [];
                                                  const newAnswers = currentAnswers.includes(option.id)
                                                    ? currentAnswers.filter((id) => id !== option.id)
                                                    : [...currentAnswers, option.id];
                                                  setPreviewAnswers(prev => ({ ...prev, [q.id]: newAnswers }));
                                                }
                                              }}
                                              className={`w-full group relative flex items-center gap-6 p-6 rounded-[1.75rem] border-2 transition-all duration-300 transform active:scale-[0.98] ${
                                                isSelected
                                                  ? 'bg-indigo-50/50 border-indigo-600 shadow-xl shadow-indigo-100/50' 
                                                  : 'bg-white border-slate-100 hover:border-indigo-100'
                                              }`}
                                            >
                                              <div className={`w-8 h-8 rounded-xl border-2 flex items-center justify-center shrink-0 transition-all duration-300 ${
                                                isSelected
                                                  ? 'bg-indigo-600 border-indigo-600 shadow-lg shadow-indigo-200' 
                                                  : 'bg-white border-slate-200 group-hover:border-slate-300'
                                              }`}>
                                                {isSelected && <CheckCircle2 className="w-5 h-5 text-white" />}
                                              </div>
                                              <span className={`text-lg font-black transition-colors ${isSelected ? 'text-indigo-900' : 'text-slate-600 group-hover:text-slate-800'}`}>
                                                {option.text}
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <textarea
                                        value={previewAnswers[q.id] || ''}
                                        onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                        className="w-full bg-slate-50 border-2 border-slate-100 rounded-[1.75rem] p-8 min-h-[180px] outline-none focus:border-indigo-500 focus:bg-white text-lg font-black text-slate-800 placeholder:text-slate-200 transition-all"
                                        placeholder="វាយបញ្ចូលចម្លើយរបស់អ្នកនៅទីនេះ..."
                                      />
                                    )}
                                  </div>
                               </div>
                            )}
                         </motion.div>
                       );
                    })}

                    <div className="pt-10 flex flex-col items-center gap-6 animate-in fade-in slide-in-from-bottom-8 duration-700">
                       <div className="h-1 bg-slate-100 w-full rounded-full" />
                       <div className="text-center space-y-4 max-w-md">
                          <h3 className="text-2xl font-black text-slate-800">រួចរាល់ហើយឬនៅ?</h3>
                          <p className="text-slate-400 font-medium">សូមពិនិត្យមើលចម្លើយរបស់អ្នកឱ្យបានច្បាស់លាស់ មុននឹងបញ្ជូនវិញ្ញាសានេះ។</p>
                       </div>
                       <button 
                         onClick={handleExamSubmit}
                         className="flex items-center gap-4 bg-indigo-600 text-white px-16 py-6 rounded-3xl font-black text-xl shadow-2xl shadow-indigo-200 hover:scale-105 active:scale-95 transition-all"
                       >
                          បញ្ជូនវិញ្ញាសា <ArrowDownToLine className="w-6 h-6 rotate-180" />
                       </button>
                    </div>
                </div>
             )}
          </div>
        )}
      </main>

      {/* Floating Action Bar (Side) */}
      {activeTab === 'edit' && !isStudentMode && (
        <div className="fixed right-4 md:right-10 bottom-8 md:top-1/2 -translate-y-0 md:-translate-y-1/2 flex flex-row md:flex-col items-center gap-4 z-50 transition-all hover:translate-x-[-4px] group p-4">
           <button 
             onClick={() => addQuestion(QuestionType.MULTIPLE_CHOICE)}
             className="w-14 h-14 bg-indigo-600 text-white rounded-2xl hover:bg-white hover:text-indigo-600 transition-all shadow-xl shadow-indigo-200 active:scale-90 flex items-center justify-center border-4 border-transparent hover:border-indigo-100" 
             title="បន្ថែមសំណួរ"
           >
              <Plus className="w-8 h-8 stroke-[3]" />
           </button>

           <div className="hidden md:block h-px w-8 bg-slate-200/60 mx-auto my-1" />
           
           <button 
             onClick={scrollToAi}
             className="w-14 h-14 flex items-center justify-center bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-2xl transition-all shadow-sm active:scale-90" 
             title="នាំចូលសំណួរ (AI)"
           >
              <ArrowDownToLine className="w-7 h-7 rotate-180" />
           </button>
           
           <button 
             onClick={() => addQuestion(QuestionType.HEADING)}
             className="w-14 h-14 flex items-center justify-center bg-amber-50 text-amber-600 hover:bg-amber-600 hover:text-white rounded-2xl transition-all shadow-sm active:scale-90" 
             title="បន្ថែមចំណងជើង និងការពិពណ៌នា"
           >
              <TypeIcon className="w-7 h-7" />
           </button>

           <button 
             onClick={() => addQuestion(QuestionType.IMAGE)}
             className="w-14 h-14 flex items-center justify-center bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white rounded-2xl transition-all shadow-sm active:scale-90" 
             title="បន្ថែមរូបភាព"
           >
              <ImageIcon className="w-7 h-7" />
           </button>

           <button 
             onClick={() => addQuestion(QuestionType.VIDEO)}
             className="w-14 h-14 flex items-center justify-center bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-2xl transition-all shadow-sm active:scale-90" 
             title="បន្ថែមវីដេអូ"
           >
              <PlayCircle className="w-7 h-7" />
           </button>

           <button 
             onClick={() => addQuestion(QuestionType.SECTION)}
             className="w-14 h-14 flex items-center justify-center bg-violet-50 text-violet-600 hover:bg-violet-600 hover:text-white rounded-2xl transition-all shadow-sm active:scale-90" 
             title="បន្ថែមផ្នែក"
           >
              <Layers className="w-7 h-7" />
           </button>
        </div>
      )}
    </div>
  );
}
