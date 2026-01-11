import React, { useState } from 'react';
import { VisitorSession } from './components/VisitorSession';
import { UserData, SessionLog, DiarizedResponse } from './types'; 

const App: React.FC = () => {
  const [userData] = useState<UserData>({ name: '', photo: null });

  const handleFinishCall = async (newSession?: SessionLog, rawResponse?: DiarizedResponse) => {
  console.log('[Raw AI response]', rawResponse);
  
  if (rawResponse) {
    try {
      const response = await fetch('http://localhost:5000/api/save-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: rawResponse.labeledTranscript,
          summary: rawResponse.summary 
        })
      });
      
      const result = await response.json();
      console.log('Session saved:', result);
    } catch (err) {
      console.error('Failed to save session:', err);
    }
  } else {
    console.log('No rawResponse to save');
  }
};

  return (
    <div className="min-h-screen bg-slate-50 overflow-x-hidden">
      <VisitorSession 
        userData={userData} 
        onNavigateToDashboard={handleFinishCall} 
      />
    </div>
  );
};

export default App;
