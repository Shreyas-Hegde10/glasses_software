
export interface UserData {
  name: string;
  photo: string | null;
}

export enum AppStep {
  VISITOR_SESSION
}

export interface TranscriptSegment {
  text: string;
  role: 'user' | 'model' | 'Patient' | 'Visitor' | 'AI';
  id: string;
}

export interface SessionLog {
  id: string;
  date: string;
  title: string;
  summary: string;
  duration: string;
  transcript: TranscriptSegment[];
}

export interface DiarizedResponse {
  labeledTranscript: Array<{
    speaker: string;
    text: string;
  }>;
  summary: string;
}
