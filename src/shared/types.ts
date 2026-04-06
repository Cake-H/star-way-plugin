/** 标准化简历 JSON（可按你云端模型扩展字段） */
export type ResumePayload = Record<string, unknown>;

export type AuthState = {
  /** 对应服务端 SmsLoginResultVO.token，请求头 Bearer */
  accessToken: string | null;
  userId: number | null;
  /** 最近一次登录手机号，用于弹窗展示 */
  phone: string | null;
  /** 登录接口返回，便于首次引导 */
  newUser: boolean;
  expiresAt: number | null;
};

export type SiteMappingRule = {
  /** 页面特征：域名 + 路径前缀或自定义 id */
  siteKey: string;
  /** selector 或字段名 -> 简历 JSON 路径，如 "basic.name" */
  fieldMap: Record<string, string>;
  updatedAt: number;
};

/** 与后端 SmsLoginResultVO 对齐 */
export type SmsLoginResultVO = {
  token: string;
  userId: number;
  newUser: boolean;
  expiresInSeconds: number;
};
