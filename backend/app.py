from flask import Flask, request, jsonify
from flask_cors import CORS
from pymongo import MongoClient
import datetime
import os
from dotenv import load_dotenv

load_dotenv('.env.local')

app = Flask(__name__)
CORS(app)

# MongoDB connection
uri = os.getenv('MONGODB_URI')
db_name = os.getenv('DATABASE_NAME')

client = MongoClient(uri)
db = client[db_name]
conversations_collection = db['conversations']

@app.route('/api/save-session', methods=['POST'])
def save_session():
    """Save a visitor conversation session with transcript and summary"""
    try:
        data = request.json
        print("Received request to save session")
        print(f"   Summary length: {len(data.get('summary', ''))}")
        print(f"   Transcript items: {len(data.get('transcript', []))}")
        
        summary = data.get('summary')
        transcript = data.get('transcript')
        
        # Validate required fields
        if not summary or not transcript:
            print("❌ Validation failed: Missing summary or transcript")
            return jsonify({'error': 'Summary and transcript are required'}), 400
        
        # Validate transcript is an array
        if not isinstance(transcript, list):
            return jsonify({'error': 'Transcript must be an array of messages'}), 400
        
        # Validate each message has speaker and text
        for msg in transcript:
            if not isinstance(msg, dict) or 'speaker' not in msg or 'text' not in msg:
                return jsonify({'error': 'Each message must have speaker and text fields'}), 400
        
        # Create session document
        session_data = {
            'summary': summary,
            'transcript': transcript,
            'user_id': '696340fa1e6e9b4485c08c83', 
            'createdAt': datetime.datetime.utcnow()
        }
        
        result = conversations_collection.insert_one(session_data)
        
        print("   Session saved successfully!")
        print("User Id:", session_data['user_id'])
        print(f"   Session ID: {result.inserted_id}")
        print(f"   Database: {db_name}")
        print("   Collection: conversations")
        
        return jsonify({
            'success': True,
            'sessionId': str(result.inserted_id)
        }), 201
        
    except Exception as e:
        print(f"Save session error: {str(e)}")
        return jsonify({'error': 'Failed to save session'}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000)