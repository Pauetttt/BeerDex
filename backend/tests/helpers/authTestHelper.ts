import request from 'supertest';
import { app } from '../../src/app';

export async function requestRegisterVerificationCode(payload: {
  email: string;
  username: string;
  password: string;
  headers?: Record<string, string>;
}) {
  let req = request(app).post('/api/auth/register/request-code');
  if (payload.headers) {
    for (const [key, val] of Object.entries(payload.headers)) {
      req = req.set(key, val);
    }
  }
  return req.send({
    email: payload.email,
    username: payload.username,
    password: payload.password,
  });
}

export async function registerVerifiedTestUser(payload: {
  email: string;
  username: string;
  password: string;
  headers?: Record<string, string>;
}) {
  const codeRes = await requestRegisterVerificationCode({
    email: payload.email,
    username: payload.username,
    password: payload.password,
  });
  if (codeRes.status !== 200) {
    return codeRes;
  }

  let regReq = request(app).post('/api/auth/register');
  if (payload.headers) {
    for (const [key, val] of Object.entries(payload.headers)) {
      regReq = regReq.set(key, val);
    }
  }
  return regReq.send({
    email: payload.email,
    username: payload.username,
    password: payload.password,
    verificationCode: codeRes.body.devCode,
    verificationId: codeRes.body.verificationId,
  });
}
