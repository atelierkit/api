// 内部依赖
import { ROLE_ADMIN, ROLE_STUDENT } from '@shared';
import {
  MASTERY_SOURCE_ADMIN,
  MASTERY_SOURCE_PARENT,
  MASTERY_SOURCE_STUDENT,
  type MasterySource,
} from '../wrong-question/wrong-question.constant.js';

/**
 * 由操作者角色推导掌握来源（纯函数）
 *
 * 规则：管理员优先（同时具备 admin 与 student 时按管理员记），其次学生，其余按家长。
 * 注：来源必须由**服务端**推导，不能让前端传 —— 否则学生可以把“家长认定”伪造成自己的自评，
 * 而“谁认为他会了”正是这个字段存在的唯一理由。
 *
 * @param roles 当前用户的角色列表
 * @returns 掌握来源
 */
export function masterySourceOf(roles: string[]): MasterySource {
  if (roles.includes(ROLE_ADMIN)) {
    return MASTERY_SOURCE_ADMIN;
  }
  if (roles.includes(ROLE_STUDENT)) {
    return MASTERY_SOURCE_STUDENT;
  }
  return MASTERY_SOURCE_PARENT;
}
