import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useStore } from 'zustand';
import { accountSchema, type AccountValues } from '../lib/schemas';
import { accountStore } from '../lib/accountStore';
import { Groww } from '../lib/groww';

export default function AccountForm() {
  const apiKey = useStore(accountStore, (s) => s.apiKey);
  const apiSecret = useStore(accountStore, (s) => s.apiSecret);
  const token = useStore(accountStore, (s) => s.token);
  const { setCredentials, setToken } = accountStore.getState();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AccountValues>({
    resolver: yupResolver(accountSchema),
    // Store is hydrated synchronously from localStorage (page is client-only).
    defaultValues: { apiKey, apiSecret },
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const onSave = (values: AccountValues) => {
    setCredentials(values);
    setMessage({ type: 'ok', text: 'Saved to this browser.' });
  };

  const onGenerate = async (values: AccountValues) => {
    setLoading(true);
    setMessage(null);
    try {
      const token = await Groww.refreshToken(values.apiKey, values.apiSecret);
      setCredentials(values);
      setToken(token);
      setMessage({ type: 'ok', text: 'Token generated and saved.' });
    } catch (e) {
      setMessage({ type: 'err', text: (e as Error).message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="card account" onSubmit={handleSubmit(onSave)} noValidate>
      <label>
        API key
        <textarea rows={3} spellCheck={false} {...register('apiKey')} />
        {errors.apiKey && <span className="field-error">{errors.apiKey.message}</span>}
      </label>
      <label>
        API secret
        <textarea rows={2} spellCheck={false} {...register('apiSecret')} />
        {errors.apiSecret && <span className="field-error">{errors.apiSecret.message}</span>}
      </label>
      <label>
        Access token
        <textarea
          rows={6}
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Generated token appears here"
        />
      </label>

      <div className="actions">
        <button type="submit">Save</button>
        <button type="button" disabled={loading} onClick={handleSubmit(onGenerate)}>
          {loading ? 'Generating…' : 'Generate token'}
        </button>
      </div>
      {message && <p className={message.type === 'ok' ? 'msg-ok' : 'msg-err'}>{message.text}</p>}
    </form>
  );
}
