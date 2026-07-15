import { handleExam } from '../src/api/handlers.js';
import { serve } from '../src/api/serve.js';

export default serve(handleExam);
