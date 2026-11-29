/**
 * 后端雪花 ID：JSON 中可能序列化为字符串（避免 JS Number 精度丢失）。
 * 扩展内一律按字符串处理（URL 拼接天然兼容；POST body 中字符串由 Jackson 反序列化回 Long）。
 */
export type ResumeId = string | number;

/** 与后端 ResumeListItemVO 对齐 */
export type ResumeListItemVO = {
  resumeId: ResumeId;
  title: string | null;
  isDefault: number | null;
  fullName: string | null;
  updatedAt: string | null;
};

/** 与后端 ResumeDetailVO 对齐（draft 为服务端 ResumeParseDraftDto） */
export type ResumeDetailVO = {
  resumeId: ResumeId;
  title: string | null;
  isDefault: number | null;
  schemaVersion: number | null;
  updatedAt: string | null;
  draft: Record<string, unknown>;
};

export type PluginPageFormFieldDto = {
  selector: string;
  tagName?: string | null;
  inputType?: string | null;
  name?: string | null;
  id?: string | null;
  labelText?: string | null;
  placeholder?: string | null;
  currentValue?: string | null;
  visible?: boolean | null;
  required?: boolean;

  /** 网申内部字段 id，如 data-form-field-id（响应中应原样带回） */
  dataFormFieldId?: string | null;
  /** 国际化/展示标签键或文案，如 data-form-field-i18n-name */
  i18nLabel?: string | null;
  /** 扩展侧自定义稳定键（可选） */
  clientFieldKey?: string | null;

  /**
   * 同一行复合 UI 中的语义分段，与 subAssignments[].targetRole 对齐：
   * dial_code、local_number（手机号专用）、id_type、id_number（证件专用）、
   * date_start、date_end；其他无法确定语义的左右结构标 part
   */
  compoundSegment?: string | null;
  /**
   * 交互形态：plain_text、textarea、single_select、multi_select、combobox_typeahead、
   * composite_left_select、composite_right_text、date_picker、
   * radio_group（单选组，value 为选项文案）、checkbox（单复选，布尔语义）、
   * checkbox_group（多选组，value 为分隔的选项文案）、cascader（级联，value 按 / 分层）
   */
  interactionMode?: string | null;
  /** 下拉/联想/单多选组的可见候选项（≤40），未采集则勿捏造 */
  optionLabelsSample?: string[] | null;
};

export type PluginPageFormSnapshotDto = {
  pageUrl?: string | null;
  pageTitle?: string | null;
  fields: PluginPageFormFieldDto[];
  /** 采集阶段异常（仍带合法 fields 数组，便于区分「无监听」与「扫描抛错」） */
  collectError?: string | null;
};

export type PluginAutofillPlanRequest = {
  resumeId: ResumeId;
  page: PluginPageFormSnapshotDto;
};

/**
 * 与后端 `PluginSubAssignmentDto` 对齐：复合行内单个子控件的 selector + 值 + 语义角色。
 * `labelText` / `interactionMode` / 锚点等可由扩展在写回前按快照合并，便于 Tooltip 与分支写回。
 */
export type PluginSubAssignmentDto = {
  selector: string;
  value: string | null;
  /** dial_code、local_number、id_type、id_number、date_start 等 */
  targetRole?: string | null;
  labelText?: string | null;
  interactionMode?: string | null;
  dataFormFieldId?: string | null;
  i18nLabel?: string | null;
  clientFieldKey?: string | null;
  /** 快照采集的下拉候选项样本，用于自动点选确认 */
  optionLabelsSample?: string[] | null;
  /** 扩展内部字段（非后端契约）：该子控件快照已有非空 currentValue，执行时默认跳过（§7.6） */
  prefilledValue?: string | null;
};

export type PluginFieldAssignmentDto = {
  selector: string;
  value: string | null;
  /** 可选：用于浮层提示（可由扩展根据快照合并） */
  labelText?: string | null;
  /** 建议填写顺序，1 最先（与后端 Integer order 一致） */
  order?: number | null;
  /** 后端可选：置信度 0~1 */
  confidence?: number | null;
  /** 后端可选：匹配类型，如 exact / fuzzy / guess */
  matchType?: string | null;
  /** 不确定但仍尝试自动填时的机器可读说明 */
  skipReason?: string | null;
  /** 给用户看的极短说明 */
  userHint?: string | null;
  /** 锚点回显，便于写回与多站点 */
  dataFormFieldId?: string | null;
  i18nLabel?: string | null;
  clientFieldKey?: string | null;
  /** 复合字段子赋值，与 {@link PluginSubAssignmentDto} 列表一致 */
  subAssignments?: PluginSubAssignmentDto[] | null;
  /** 与快照 interactionMode 对齐；combobox_typeahead、composite_left_select、date_picker 等走专用写回 */
  interactionMode?: string | null;
  /** 与快照 compoundSegment 对齐（date_start、local_number 等） */
  compoundSegment?: string | null;
  /** 若后端把子角色挂在主行上（少见），与快照 compoundSegment 对齐 */
  targetRole?: string | null;
  /** 快照采集的下拉候选项样本，用于自动点选确认 */
  optionLabelsSample?: string[] | null;
  /** 后端返回的多个候选值（按优先级排序），主 value 匹配不到时依次尝试 */
  fallbackValues?: string[];
  /**
   * 扩展内部字段（非后端契约）：采集快照时该控件已有非空 currentValue。
   * 按对接说明 §7.6，执行时默认跳过不覆盖；由 SW 合并快照元数据时写入。
   */
  prefilledValue?: string | null;
  /**
   * 扩展内部字段（非后端契约）：日期区间拆步时同组另一半的值。
   * date_start 步挂结束值、date_end 步挂开始值，供孤步（无批次 peer、
   * 本行也无已提交值）重放完整「开始→结束」点选，见 expandAssignmentSteps。
   */
  peerDateValue?: string | null;
};

/** 只读/验证码/附件等需人工项，与 {@link PluginAutofillPlanResultVO#blockedFields} 对齐 */
export type PluginBlockedFieldDto = {
  selector?: string | null;
  /** 稳定原因码：readonly、captcha、attachment、no_mapping 等 */
  reason?: string | null;
  userHint?: string | null;
  dataFormFieldId?: string | null;
  i18nLabel?: string | null;
  clientFieldKey?: string | null;
};

export type PluginAutofillPlanResultVO = {
  fillable: boolean;
  hint: string | null;
  assignments: PluginFieldAssignmentDto[];
  blockedFields?: PluginBlockedFieldDto[] | null;
  /** 命中的站点模板 id（未命中为 null）；反馈接口需原样透传 */
  siteId?: string | null;
};

/** 提交异步一键填表任务成功时的 data */
export type PluginAutofillPlanTaskSubmitVO = {
  taskId: string;
  pollPathTemplate: string;
};

/** 异步任务状态（与后端枚举一致，请严格比较） */
export type PluginAutofillTaskStatus =
  | "PENDING"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED";

/** GET 轮询快照 data */

/**
 * 与后端 `PluginResumeModuleCountsVO` 对齐（与 `ResumeParseDraftDto` 各 List 的 size 一致）。
 * Java `int` 缺省 0；JSON 可能省略字段，故均为可选。
 */
export type PluginResumeModuleCountsVO = {
  /** draft.educations */
  educationCount?: number | null;
  /** draft.works */
  workCount?: number | null;
  /** draft.projects */
  projectCount?: number | null;
  /** draft.campusExperiences */
  campusExperienceCount?: number | null;
  /** draft.skills */
  skillCount?: number | null;
  /** draft.languages */
  languageCount?: number | null;
  /** draft.certificates */
  certificateCount?: number | null;
  /** draft.awards */
  awardCount?: number | null;
  /** draft.publications */
  publicationCount?: number | null;
};

/**
 * 与后端 `PluginAutofillResumeContextVO` 对齐（一键填表前置上下文）。
 * `updatedAt`：Jackson 通常序列化为 ISO-8601 字符串。
 */
export type PluginAutofillResumeContextVO = {
  resumeId?: ResumeId | null;
  schemaVersion?: number | null;
  updatedAt?: string | null;
  moduleCounts?: PluginResumeModuleCountsVO | null;
  /** 日期字段精度映射：clientFieldKey 模式（可含 * 通配）→ "date"（完整日期）| "year_month"（仅年月） */
  dateFieldPrecision?: Record<string, string> | null;
};

/** 与 {@link PluginAutofillResumeContextVO} 相同（历史命名） */
export type PluginAutofillContextVO = PluginAutofillResumeContextVO;

export type PluginAutofillPlanTaskSnapshotVO = {
  taskId: string;
  status: PluginAutofillTaskStatus;
  phase: string;
  message: string;
  percent: number;
  createdAtEpochMs: number;
  updatedAtEpochMs: number;
  result: PluginAutofillPlanResultVO | null;
  /** 任务 RUNNING 期间推送的增量结果（确定性匹配先行，LLM 结果后续合并） */
  partialResult?: PluginAutofillPlanResultVO | null;
  errorMessage: string | null;
};

/** 填写完成后上报给后端的反馈（与后端 `/autofill-plan/feedback` 最新契约对齐） */
export type PluginFieldFeedbackStatus = "filled" | "skipped" | "error";

/** 失败原因码（error 时必填） */
export type PluginFieldFeedbackFailReason =
  | "selector_miss"
  | "option_not_found"
  | "date_nav_failed"
  | "readonly"
  | "other";

export type PluginFieldFeedbackItem = {
  selector: string;
  /** 客户端锚点，响应原样带回，便于后端跨站点对齐 */
  clientFieldKey?: string | null;
  status: PluginFieldFeedbackStatus;
  /** status=error 时必填；filled/skipped 留空 */
  failReason?: PluginFieldFeedbackFailReason | null;
  /** 实际写入值，后端会脱敏（手机号/身份证号掩码） */
  actualValue?: string | null;
};

export type PluginAutofillFeedbackRequest = {
  resumeId: ResumeId;
  /** 异步路径带 taskId，同步路径留空 */
  taskId?: string | null;
  pageUrl?: string | null;
  /** 从 plan 结果 result.siteId 透传；未命中站点模板为 null */
  siteId?: string | null;
  fields: PluginFieldFeedbackItem[];
};

/** GET /autofill-feedback/stats：按失败原因聚合（count 降序） */
export type PluginAutofillFeedbackReasonCountVO = {
  reason: string;
  count: number;
};

/** GET /autofill-feedback/stats：按字段/站点聚合（fillRate 升序，最差在前） */
export type PluginAutofillFeedbackFieldCountVO = {
  key: string;
  total: number;
  filled: number;
  /** 0~1 */
  fillRate: number;
};

/**
 * 我的填写反馈统计（当前 userId 聚合）。
 * days 缺省 30、上限 90；fillRate = filledCount / totalFields（totalFields=0 时为 0）。
 */
export type PluginAutofillFeedbackStatVO = {
  days: number;
  totalFields: number;
  filledCount: number;
  skippedCount: number;
  errorCount: number;
  /** 0~1 */
  fillRate: number;
  byFailReason: PluginAutofillFeedbackReasonCountVO[];
  byClientFieldKey: PluginAutofillFeedbackFieldCountVO[];
  bySiteHost: PluginAutofillFeedbackFieldCountVO[];
};

/* ================================================================
   投递记录识别入库（POST /job-application/parse-and-save）
   ================================================================ */

/** 请求体：pageUrl 为判重键（用户+网址+公司+岗位），须原样上送 */
export type PluginJobApplicationParseRequest = {
  pageUrl: string;
  pageTitle?: string;
  /** 页面正文快照（去 script/style/nav/footer 后的 innerText，扩展侧先截断 ~10000 字） */
  textContent?: string;
};

/** 单条处理结果：duplicated=true 表示判重命中已有记录（本次未新建，applicationId 为已有记录 id） */
export type PluginJobApplicationParseItemVO = {
  /** 记录 id（雪花 ID 可能序列化为字符串，按 string|number 处理） */
  applicationId: number | string;
  companyName: string;
  position: string;
  /** YYYY-MM-DD；页面无明确投递日期时默认当天 */
  applyDate: string;
  /** 进度 code：APPLIED/ASSESSMENT/SCREENING/RESCREEN/WRITTEN_TEST/INTERVIEW_1/INTERVIEW_2/FINAL_INTERVIEW/OFFER/TERMINATED */
  progress: string;
  /** 即请求的 pageUrl */
  applyUrl: string;
  duplicated: boolean;
};

/**
 * 识别结果。parsed=false = 大模型未产出结构化结果，已降级为仅存档网址+标题
 * （记录照样入库，公司/岗位为空串，属成功结果，勿按失败重试）。
 */
export type PluginJobApplicationParseResultVO = {
  parsed: boolean;
  records: PluginJobApplicationParseItemVO[];
};
