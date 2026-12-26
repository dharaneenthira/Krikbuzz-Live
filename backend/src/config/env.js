import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/krikbuzz_live',
  jwtSecret: process.env.JWT_SECRET || 'dev_jwt_secret_krikbuzz_live_2026',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'allam-2-7b',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  clientOrigin:
    process.env.FRONTEND_URL ||
    process.env.CLIENT_ORIGIN ||
    'http://localhost:5173',
};
