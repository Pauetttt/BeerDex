import request from 'supertest';
import { app } from '../../src/app';
import { CURRENT_LEGAL_VERSION } from '../../src/config/legalPolicies';

export async function requestRegisterVerificationCode(payload: {
  email: string;
  username: string;
  password: string;
  acceptedLegalVersion?: string;
  isAdultConfirmed?: boolean;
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
    acceptedLegalVersion: payload.acceptedLegalVersion ?? CURRENT_LEGAL_VERSION,
    isAdultConfirmed: payload.isAdultConfirmed ?? true,
  });
}

export async function registerVerifiedTestUser(payload: {
  email: string;
  username: string;
  password: string;
  acceptedLegalVersion?: string;
  isAdultConfirmed?: boolean;
  headers?: Record<string, string>;
}) {
  const acceptedLegalVersion = payload.acceptedLegalVersion ?? CURRENT_LEGAL_VERSION;
  const isAdultConfirmed = payload.isAdultConfirmed ?? true;

  const codeRes = await requestRegisterVerificationCode({
    email: payload.email,
    username: payload.username,
    password: payload.password,
    acceptedLegalVersion,
    isAdultConfirmed,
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
    acceptedLegalVersion,
    isAdultConfirmed,
    verificationCode: codeRes.body.devCode,
    verificationId: codeRes.body.verificationId,
  });
}
