import { createClient } from '@supabase/supabase-js';
import { callFunction } from './firebase';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

let _client = null;

export function getSupabase() {
  if (_client) return _client;
  if (!supabaseUrl || !supabaseAnonKey) {
    console.warn('Supabase URL ou Anon Key não configurados no arquivo .env (VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY). Upload de arquivos ficará desabilitado.');
    return null;
  }
  _client = createClient(supabaseUrl, supabaseAnonKey);
  return _client;
}

export const supabase = getSupabase();

/**
 * Faz upload de um arquivo para o Supabase Storage
 * @param {File} file O arquivo a ser enviado
 * @param {{ purpose: string, professionalId?: string }} target Destino autorizado no servidor
 * @returns {Promise<string>} A URL pública do arquivo
 */
export const uploadToSupabase = async (file, target) => {
  try {
    const client = getSupabase();
    if (!client) {
      throw new Error('Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.');
    }
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
      throw new Error('Envie uma imagem JPG, PNG ou WebP de até 5 MB.');
    }

    const authorization = await callFunction('authorizeSupabaseUpload', {
      purpose: target?.purpose,
      professionalId: target?.professionalId,
      contentType: file.type,
      fileSize: file.size,
    });
    const { bucket, path, token, publicUrl } = authorization.data || {};
    if (!bucket || !path || !token || !publicUrl) {
      throw new Error('Não foi possível autorizar o envio desta imagem.');
    }

    const { error } = await client.storage
      .from(bucket)
      .uploadToSignedUrl(path, token, file, {
        cacheControl: '3600',
        contentType: file.type
      });

    if (error) {
      throw error;
    }

    return publicUrl;
  } catch (error) {
    console.error('Erro no upload para Supabase:', error);
    throw error;
  }
};
