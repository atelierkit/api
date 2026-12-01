// 内部依赖
import {
  RELATION_PARENT,
  RELATION_TEACHER,
} from './student-relation.entity.js';

/**
 * 判定用的最小用户形状
 *
 * 注：只取 `id` 与 `roles`，不依赖 `UserEntity` —— 这样纯函数可以在单测里直接构造，
 * 不需要 `reflect-metadata` 或数据库。
 */
export interface AccessUser {
  /** 用户ID */
  id: number;
  /** 角色 ID 列表 */
  roles: string[];
}

/** 已生效的关联（调用方负责只传 `status = active` 的行） */
export interface ActiveRelation {
  /** 学生ID */
  studentId: number;
  /** 关系类型 */
  relation: string;
}

/** 可见范围 */
export interface StudentScope {
  /** 是否可见全部（仅管理员） */
  all: boolean;
  /** 可见的学生ID；`all` 为 true 时无意义 */
  studentIds: number[];
}

/** 管理员角色 */
const ADMIN = 'admin';
/** 学生角色 */
const STUDENT = 'student';
/** 家长角色 */
const PARENT = 'parent';

/**
 * 是否管理员
 *
 * @param user 当前用户
 * @returns 是否具备 admin 角色
 */
export function isAdmin(user: AccessUser): boolean {
  return user.roles.includes(ADMIN);
}

/**
 * 是否学生账号
 *
 * 注：先判管理员 —— 同时具备 admin 与 student 时应按管理员处理，
 * 否则管理员会被自己的学生身份限制住。
 *
 * @param user 当前用户
 * @returns 是否学生（且不是管理员）
 */
export function isStudent(user: AccessUser): boolean {
  return !isAdmin(user) && user.roles.includes(STUDENT);
}

/**
 * 是否可管理学生档案（建/改/删档案本身）
 *
 * 注：学生不能给学生建档 —— 那是家长与管理员的事；
 * 学生对自己的错题有「标记掌握」等写权限，但那是另一条判定，不在这里。
 *
 * @param user 当前用户
 * @returns 是否可管理档案
 */
export function canAdministerStudents(user: AccessUser): boolean {
  return isAdmin(user) || user.roles.includes(PARENT);
}

/**
 * 解析当前用户的可见学生范围
 *
 * 三种情形：
 * - 管理员 → 全部；
 * - 学生 → 仅自己（`ownStudentId` 为空说明账号还没绑档案，范围为空）；
 * - 其他（家长 / 将来的老师）→ 已生效关联里的学生。
 *
 * @param user 当前用户
 * @param ownStudentId 该账号作为学生时的档案ID（`teach_students.account_user_id` 命中的行）
 * @param relations 该账号已生效的关联
 * @returns 可见范围
 */
export function resolveStudentScope(
  user: AccessUser,
  ownStudentId: number | null,
  relations: ActiveRelation[],
): StudentScope {
  if (isAdmin(user)) {
    return { all: true, studentIds: [] };
  }
  if (isStudent(user)) {
    return {
      all: false,
      studentIds: ownStudentId === null ? [] : [ownStudentId],
    };
  }
  /** 家长 / 老师可见的学生，注：去重后排序，保证同样的输入永远得到同样的输出（便于单测与缓存） */
  const ids = Array.from(
    new Set(
      relations
        .filter(
          (row) =>
            row.relation === RELATION_PARENT ||
            row.relation === RELATION_TEACHER,
        )
        .map((row) => row.studentId),
    ),
  ).sort((a, b) => a - b);
  return { all: false, studentIds: ids };
}

/**
 * 判断范围内是否包含某个学生
 *
 * @param scope 可见范围
 * @param studentId 目标学生
 * @returns 是否可见
 */
export function canAccessStudent(
  scope: StudentScope,
  studentId: number,
): boolean {
  return scope.all || scope.studentIds.includes(studentId);
}
