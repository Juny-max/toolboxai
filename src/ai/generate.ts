import { generateText } from 'ai';
import { getAIModel } from './utils';

interface GenerateWithFallbackOptions {
  system: string;
  prompt: string;
  skipPrimary?: boolean;
}

function shouldFallbackToSecondary(error: any): boolean {
  if (!error) {
    return false;
  }

  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  const responseBody = typeof error.responseBody === 'string' ? error.responseBody.toLowerCase() : '';
  const status = error.statusCode ?? error.status;
  const issues: any[] | undefined = Array.isArray(error.issues) ? error.issues : Array.isArray(error?.cause?.issues) ? error.cause.issues : undefined;

  if (
    status === 401 ||
    status === 403 ||
    status === 429 ||
    message.includes('too many requests') ||
    message.includes('429') ||
    message.includes('api key not valid') ||
    message.includes('invalid api key') ||
    message.includes('unauthorized') ||
    message.includes('forbidden') ||
    responseBody.includes('api_key_invalid') ||
    responseBody.includes('invalid api key') ||
    responseBody.includes('unauthorized')
  ) {
    return true;
  }

  if (message.includes('invalid json response') || message.includes('type validation failed')) {
    return true;
  }

  if (error?.name === 'AI_TypeValidationError' || error?.cause?.name === 'AI_TypeValidationError') {
    return true;
  }

  if (responseBody.includes('"finishReason": "MAX_TOKENS"') || responseBody.includes('MAX_TOKENS')) {
    return true;
  }

  if (issues && issues.some((issue) => Array.isArray(issue?.path) && issue.path.includes('parts'))) {
    return true;
  }

  return false;
}

/**
 * Generate text with automatic fallback from Google Gemini to OpenRouter on provider errors
 */
export async function generateWithFallback(options: GenerateWithFallbackOptions): Promise<string> {
  const hasGoogleKey = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim());
  const hasOpenRouterKey = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  if (!hasGoogleKey && !hasOpenRouterKey) {
    throw new Error(
      'AI is not configured. Set GOOGLE_GENERATIVE_AI_API_KEY or OPENROUTER_API_KEY in the deployment environment, then redeploy.'
    );
  }

  const { primary, fallback } = getAIModel();
  
  const callModel = async (model: any, label: 'Primary' | 'Fallback', maxTokens = 2000) => {
    const result = await generateText({
      model,
      system: options.system,
      prompt: options.prompt,
      maxTokens,
    });

    if (!result.text || result.text.trim().length === 0) {
      throw new Error(`${label} model returned an empty response`);
    }

    console.log(`${label} model response (first 200 chars):`, result.text.substring(0, 200));
    return result.text;
  };

  if (options.skipPrimary) {
    if (!hasOpenRouterKey) {
      throw new Error('OpenRouter fallback is not configured. Set OPENROUTER_API_KEY in the deployment environment.');
    }
    return callModel(fallback as any, 'Fallback', 1800);
  }

  if (!hasGoogleKey) {
    if (!hasOpenRouterKey) {
      throw new Error('No configured AI provider is available.');
    }
    return callModel(fallback as any, 'Fallback', 1800);
  }

  try {
    return await callModel(primary as any, 'Primary');
  } catch (error: any) {
    if (hasOpenRouterKey && shouldFallbackToSecondary(error)) {
      console.log('⚠️ Primary model unavailable, attempting fallback model...', error?.message);
      try {
        return await callModel(fallback as any, 'Fallback', 1800);
      } catch (fallbackError: any) {
        console.error('Fallback model also failed:', fallbackError?.message || fallbackError);
        throw fallbackError;
      }
    }

    console.error('AI generation error:', error?.message || error);
    throw error;
  }
}
