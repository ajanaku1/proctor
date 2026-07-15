import { handleChallenge } from '../src/api/handlers.js';
import { serve } from '../src/api/serve.js';

export default serve(handleChallenge);
