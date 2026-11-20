import * as yup from 'yup';

export const accountSchema = yup.object({
  apiKey: yup.string().trim().required('API key is required'),
  apiSecret: yup.string().trim().required('API secret is required'),
});

export type AccountValues = yup.InferType<typeof accountSchema>;
