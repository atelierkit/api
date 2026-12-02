// 外部依赖
import {
  Injectable,
  HttpException,
  HttpStatus,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsSelect, MoreThan, InsertResult } from 'typeorm';
import { Subject } from 'rxjs';
// 内部依赖
import { CreateEntity, UpdateEntity } from '../common/common.entity.js';
import { CommonService } from '../common/common.service.js';
import { random } from '../common/common.util.js';
import { RetryAfterException } from '../common/retry-after.exception.js';
import { Email } from '../email/email.interface.js';
import { EmailService } from '../email/email.service.js';
import { OperateService } from '../operate/operate.service.js';
import { QueueService } from '../queue/queue.service.js';
import { RedisService } from '../redis/redis.service.js';
import { fileStorage } from '../storage/local.storage.js';
import { AVATAR_KEY_PREFIX } from '../storage/storage.constant.js';
import { isSafeKey, toStorageKey } from '../storage/storage.util.js';
import { storageUrl } from '../storage/url.js';
import {
  TOKEN_DEVICE_MAX,
  TOKEN_VALIDS,
  TOKEN_VALID_DEFAULT,
} from '../token/token.constant.js';
import { normalizeDevice, sameDevice } from '../token/token.util.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password.util.js';
import {
  CHECK_LIMIT_PER_MINUTE,
  EMAIL_CHANGE_FAIL_MAX,
  EMAIL_CHANGE_VALID_MINUTES,
  LOGIN_FAIL_MAX,
  LOGIN_FAIL_TTL,
  LOGIN_LOCK_TTL,
  LOGIN_LIMIT_PER_MINUTE,
  PASSWORD_MAX,
  PASSWORD_MIN,
  RESET_FAIL_MAX,
  RESET_VALID_MINUTES,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_RE,
  USER_MAX,
} from './user.constant.js';
import {
  EmailConfirmDto,
  LoginDto,
  PasswordDto,
  RegisterDto,
  ResetDto,
  UserManageCreateDto,
  UserManageUpdateDto,
} from './user.dto.js';
import { UserEntity, UserLogEntity } from './user.entity.js';

/** 用户服务 */
@Injectable()
export class UserService extends CommonService<UserEntity, UserLogEntity> {
  protected name = 'user';
  /** 授权结果订阅 */
  result: Subject<Record<string, string>>;
  /**
   * 构造函数
   *
   * @param redisSrv 缓存服务
   * @param emailSrv 邮件服务
   * @param operateSrv 操作序号服务
   * @param queueSrv 队列服务
   * @param userRepository 用户存储器
   * @param userLogRepository 用户日志存储器
   */
  constructor(
    private readonly redisSrv: RedisService,
    private readonly emailSrv: EmailService,
    protected readonly operateSrv: OperateService,
    protected readonly queueSrv: QueueService,
    @InjectRepository(UserEntity)
    protected readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserLogEntity)
    protected readonly userLogRepository: Repository<UserLogEntity>,
  ) {
    super(operateSrv, queueSrv, userRepository, userLogRepository);
    this.result = new Subject<Record<string, string>>();
  }

  /**
   * 获取用户清单（管理员管理页面）
   *
   * @param operateId 操作序号，用于获取增量数据
   * @returns 用户清单
   */
  async index(operateId: number = -1) {
    /** 用户清单 */
    const rows = await this.userRepository.find({
      select: {
        id: true,
        username: true,
        name: true,
        avatar: true,
        email: true,
        status: true,
        roles: true,
        create: { userId: true, at: true },
        update: {
          userId: true,
          at: true,
          operateId: true,
          operate: true,
          reqId: true,
        },
      } as FindOptionsSelect<UserEntity>,
      where: {
        update: { operateId: MoreThan(operateId) },
      },
    });
    // 库里存的是存储 key，下发前统一转成可加载地址（外链原样返回）；
    // 注：就地赋值而不是 `{...row}` —— 展开会丢掉实体的原型方法（`userLoad`），类型上直接不兼容
    // 注：并发转换 —— 对象存储驱动下每行都要现签一次地址，串行会让列表随行数线性变慢
    await Promise.all(
      rows.map(async (row) => {
        row.avatar = await storageUrl(row.avatar);
      }),
    );
    return rows;
  }

  /**
   * 创建用户（管理端）
   *
   * 注：覆盖基类实现 —— 用户名需先归一化、密码需先哈希，否则明文入库且该账号永远登录不上；
   * 自助注册走 `register()`，两者的差别在于入口与开关，落库字段保持一致
   *
   * @param value 用户创建信息
   * @param userId 操作用户ID
   * @param reqId 请求日志ID
   * @returns 新用户ID
   * @throws BadRequestException 用户名或密码不符合规则时抛出
   * @throws ConflictException 用户名/邮箱已占用或用户数已达上限时抛出
   */
  async create(
    value: UserManageCreateDto,
    userId: number = 0,
    reqId: number = 0,
  ) {
    /** 归一化并校验用户名 */
    const username = this.checkUsername(value.username);
    // 密码策略校验
    this.checkPassword(value.password, username);
    /** 归一化邮箱，注：空串转 NULL，否则第二个不填邮箱的用户会撞唯一索引 */
    const email = this.toEmail(value.email);
    /** 用户名存在标记 */
    if (await this.userRepository.existsBy({ username })) {
      throw new ConflictException(`用户名${username}已被占用！`);
    }
    // 邮箱为可选资料，填了才校验唯一性
    if (email && (await this.userRepository.existsBy({ email }))) {
      throw new ConflictException(`邮箱${email}已被使用！`);
    }
    /** 当前用户数 */
    const count = await this.userRepository.count();
    if (count >= USER_MAX) {
      throw new ConflictException(
        `当前系统限制最大用户数为${USER_MAX}，无法继续创建！`,
      );
    }
    /** 密码哈希，注：scrypt 约 50-100ms */
    const password = await hashPassword(value.password);
    return super.create(
      {
        username,
        password,
        passwordAt: Date.now(),
        email,
        name: (value.name ?? '').trim() || username,
        // 头像只能来自上传接口，新建时不接受外部地址（前端建号后再单独上传）
        avatar: this.toAvatarKey(value.avatar ?? ''),
        roles: value.roles ?? [],
        status: value.status ?? true,
      },
      userId,
      reqId,
    );
  }

  /**
   * 更新用户（管理端）
   *
   * 注：覆盖基类实现 —— 邮箱需归一化后落库（空串转 NULL，避免撞唯一索引）；
   * 只处理提交了的字段，未提交的字段保持原值
   *
   * @param id 用户ID
   * @param value 用户更新信息
   * @param userId 操作用户ID
   * @param reqId 请求日志ID
   * @returns 用户ID
   * @throws NotFoundException 用户不存在时抛出
   * @throws ConflictException 用户名或邮箱被其他用户占用时抛出
   */
  async update(
    id: number,
    value: UserManageUpdateDto,
    userId: number = 0,
    reqId: number = 0,
  ) {
    /** 用户，注：需要邮箱与用户名原值判断「是否真的改了」 */
    const user = await this.show(id, 'status');
    if (!user) {
      throw new NotFoundException(`当前用户不存在！`);
    }
    /** 归一化邮箱 */
    const email = this.toEmail(value.email);
    // 邮箱被其他用户占用时提前拦截，注：自己沿用原邮箱不算冲突
    if (email && email !== user.email) {
      /** 邮箱存在标记 */
      const exist = await this.userRepository.existsBy({ email });
      if (exist) {
        throw new ConflictException(`邮箱${email}已被使用！`);
      }
    }
    /**
     * 归一化用户名
     *
     * 注：与建号走同一个 `checkUsername`（trim + 小写 + 字符与长度规则），
     * 改名后令牌仍以用户ID识别（`<id>:<code>`），当前会话不会失效。
     * 未提交（`undefined`）表示不改；提交空串视作非法，由 `checkUsername` 拦下。
     */
    const username =
      value.username === undefined ? undefined : this.checkUsername(value.username);
    // 用户名被其他账号占用时提前拦截，注：自己沿用原用户名不算冲突
    if (username && username !== user.username) {
      /** 用户名存在标记 */
      const exist = await this.userRepository.existsBy({ username });
      if (exist) {
        throw new ConflictException(`用户名${username}已被占用！`);
      }
    }
    /** 被替换掉的旧头像 key，注：只有提交了 avatar 才需要清理 */
    const staleKey =
      value.avatar === undefined ? null : await this.avatarKeyOf(id);
    /**
     * 待落盘的头像值
     *
     * 注：只接受上传接口产出的存储 key。头像的唯一写入口是 `POST user/avatar`，
     * 这里若放行任意 URL，库里会混进对象存储的预签名地址（一小时后失效）或外部图床，
     * 读侧既无法判断该不该删除旧文件，也无法在换驱动时保证可访问。
     * 空串表示清空头像。
     */
    const avatar =
      value.avatar === undefined ? undefined : this.toAvatarKey(value.avatar);
    /** 更新结果 */
    let result: number;
    try {
      result = await super.update(
        id,
        {
          ...(username === undefined ? {} : { username }),
          ...(value.name === undefined ? {} : { name: value.name.trim() }),
          ...(avatar === undefined ? {} : { avatar }),
          ...(value.email === undefined ? {} : { email }),
          ...(value.status === undefined ? {} : { status: value.status }),
          ...(value.roles === undefined ? {} : { roles: value.roles }),
        },
        userId,
        reqId,
      );
    } catch (error) {
      /**
       * 并发改名：上面的预检查与被占用之间可能插进另一个请求，最终由唯一索引拦下。
       * 这种 23505 要给 409 而不是 500 —— 前端要按「换一个名字」提示用户。
       */
      const code = (error as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException('用户名或邮箱已被占用！');
      }
      throw error;
    }
    // 先落库再删文件：删除失败的代价是一个孤儿文件，反过来（先删后落库）会让头像直接 404
    if (staleKey && staleKey !== avatar) {
      await fileStorage().remove(staleKey);
    }
    return result;
  }

  /**
   * 校验并归一化待落盘的头像值
   *
   * 注：合法值只有两种 —— 上传接口产出的 `avatar/` 前缀存储 key，或空串（清空）。
   * 外部图床地址与对象存储的预签名地址一律拒绝，避免库里出现「一小时后失效」的值。
   *
   * @param value 提交的头像值
   * @returns 存储 key，空串表示清空
   * @throws BadRequestException 值不是本服务上传的存储 key
   */
  private toAvatarKey(value: string): string {
    /** 归一化后的值 */
    const raw = value.trim();
    if (raw === '') {
      return '';
    }
    if (!raw.startsWith(AVATAR_KEY_PREFIX) || !isSafeKey(raw)) {
      throw new BadRequestException('头像只能通过上传接口设置！');
    }
    return raw;
  }

  /**
   * 读取用户当前头像的存储 key
   *
   * 注：`show(id, 'status')` 不含 avatar 字段，这里单独取一次；
   * 外链（历史数据）解析不出 key，返回 null 表示「没有可删除的本地文件」
   *
   * @param id 用户ID
   * @returns 存储 key，非本地文件时为 null
   */
  private async avatarKeyOf(id: number): Promise<string | null> {
    /** 用户 */
    const user = await this.userRepository.findOne({
      select: { avatar: true } as FindOptionsSelect<UserEntity>,
      where: { id },
    });
    return toStorageKey(user?.avatar);
  }

  /**
   * 获取用户信息
   *
   * 注：根据不同的type参数，返回不同的用户信息字段
   *
   * @param id 用户ID
   * @param type 数据结果类型
   * @returns 用户详情
   */
  async show(id: number, type: 'startup' | 'status' | 'login' | 'all' = 'all') {
    /** 返回字段 */
    let select: FindOptionsSelect<UserEntity>;
    if (type === 'startup') {
      select = {
        id: true,
        username: true,
        name: true,
        avatar: true,
        email: true,
        roles: true,
        tokenValid: true,
      } as FindOptionsSelect<UserEntity>;
    } else if (type === 'status') {
      select = {
        id: true,
        username: true,
        email: true,
        status: true,
        roles: true,
      } as FindOptionsSelect<UserEntity>;
    } else if (type === 'login') {
      select = {
        id: true,
        username: true,
        email: true,
        status: true,
        roles: true,
        loginTimes: true,
        firstLoginAt: true,
        tokenValid: true,
      } as FindOptionsSelect<UserEntity>;
    } else {
      select = {
        id: true,
        username: true,
        name: true,
        avatar: true,
        email: true,
        status: true,
        roles: true,
        tokenValid: true,
        loginTimes: true,
        firstLoginAt: true,
        lastLoginIp: true,
        lastLoginAt: true,
        lastSessionAt: true,
        create: { userId: true, at: true },
        update: {
          userId: true,
          at: true,
          operateId: true,
          operate: true,
          reqId: true,
        },
      } as FindOptionsSelect<UserEntity>;
    }
    /** 用户信息 */
    const user = await this.userRepository.findOne({
      select,
      where: { id },
    });
    if (!user) {
      return user;
    }
    // 只有取到 avatar 的口径才做地址转换，`status` / `login` 不含该字段，别凭空补一个空值
    const hasAvatar = type === 'startup' || type === 'all';
    if (hasAvatar) {
      // 就地赋值，保留实体原型方法（展开会让 `userLoad` 之类的实例方法丢失）
      user.avatar = await storageUrl(user.avatar);
    }
    return user;
  }

  /**
   * 获取用户的登录令牌有效期
   *
   * 注：以用户自身设置为准，历史数据或非法值统一回退到默认档位
   *
   * @param id 用户ID
   * @returns 令牌有效期（单位：分钟），注：0 表示长期有效
   * @throws NotFoundException 用户不存在时抛出
   */
  async valid(id: number) {
    /** 用户 */
    const user = await this.userRepository.findOne({
      select: { id: true, tokenValid: true } as FindOptionsSelect<UserEntity>,
      where: { id },
    });
    if (!user) {
      throw new NotFoundException(`当前用户不存在！`);
    }
    // 白名单兜底，兼容历史数据与异常值
    return this.normalizeValid(user.tokenValid);
  }

  /**
   * 归一化令牌有效期
   *
   * @param valid 原始有效期（单位：分钟）
   * @returns 白名单内的有效期，注：非法值回退到默认档位
   */
  private normalizeValid(valid: number): number {
    return TOKEN_VALIDS.includes(valid) ? valid : TOKEN_VALID_DEFAULT;
  }

  /**
   * 设置用户的登录令牌有效期
   *
   * 注：设置值作为该用户后续登录签发与令牌续期的默认值
   *
   * @param id 用户ID
   * @param valid 令牌有效期（单位：分钟），注：0 表示长期有效
   * @param reqId 请求日志ID
   * @returns 设置后的令牌有效期
   * @throws BadRequestException 有效期不在可选档位内时抛出
   */
  async setValid(id: number, valid: number, reqId: number = 0) {
    // 档位白名单校验，防止写入非法时长
    if (!TOKEN_VALIDS.includes(valid)) {
      throw new BadRequestException(`令牌有效期不合法！`);
    }
    /** 用户 */
    const user = await this.show(id, 'status');
    if (!user) {
      throw new NotFoundException(`当前用户不存在！`);
    }
    /** 创建操作序号 */
    const operateId = await this.operateSrv.create('user', 'valid', id);
    /** 设置时间 */
    const at = Date.now();
    // 更新用户的令牌有效期
    const result = await this.userRepository.update(id, {
      tokenValid: valid,
      update: { userId: id, operate: 'valid', operateId, reqId, at },
    });
    if (result.affected) {
      // 追加日志
      this.addLog(operateId);
      return valid;
    }
    throw new UnprocessableEntityException(`令牌有效期设置失败！`);
  }

  /**
   * 用户名归一化
   *
   * 注：去除首尾空格并转小写，保证同一用户名的不同书写形式命中同一账号与频控键
   *
   * @param username 原始用户名
   * @returns 归一化用户名
   */
  normalizeUsername(username: string): string {
    return (username ?? '').trim().toLowerCase();
  }

  /**
   * 校验并归一化用户名
   *
   * @param username 原始用户名
   * @returns 归一化后的用户名
   * @throws BadRequestException 不符合规则时抛出
   */
  checkUsername(username: string): string {
    /** 归一化用户名 */
    const name = this.normalizeUsername(username);
    if (!USERNAME_RE.test(name)) {
      throw new BadRequestException(
        `用户名需为${USERNAME_MIN}-${USERNAME_MAX}位小写字母、数字、下划线或短横线！`,
      );
    }
    return name;
  }

  /**
   * 校验密码复杂度
   *
   * @param password 明文密码
   * @param username 关联用户名，注：密码不允许与用户名相同
   * @throws BadRequestException 不符合规则时抛出
   */
  checkPassword(password: string, username: string = ''): void {
    if (
      !password ||
      password.length < PASSWORD_MIN ||
      password.length > PASSWORD_MAX
    ) {
      throw new BadRequestException(
        `密码长度需为${PASSWORD_MIN}-${PASSWORD_MAX}位！`,
      );
    }
    // 必须同时包含字母与数字，不强制大小写与符号，避免个人工具自己都记不住
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      throw new BadRequestException(`密码必须同时包含字母和数字！`);
    }
    if (username && password.toLowerCase() === username.toLowerCase()) {
      throw new BadRequestException(`密码不能与用户名相同！`);
    }
  }

  /**
   * 邮箱归一化
   *
   * 注：去除首尾空格并转小写，保证同一邮箱的不同书写形式命中同一账号与频控键
   *
   * @param email 原始邮箱
   * @returns 归一化邮箱
   */
  private normalizeEmail(email: string): string {
    return (email ?? '').trim().toLowerCase();
  }

  /**
   * 邮箱落库归一化
   *
   * 注：空串统一转 NULL —— users.email 上有唯一索引，多个空串会互相冲突（NULL 之间不冲突）
   *
   * @param email 原始邮箱
   * @returns 归一化邮箱或 null
   */
  toEmail(email?: string | null): string | null {
    /** 归一化邮箱 */
    const mail = this.normalizeEmail(email ?? '');
    return mail || null;
  }

  /**
   * IP 级请求频控
   *
   * @param ip 客户端IP
   * @param action 动作标识
   * @param max 每分钟最大次数，默认 3 次
   */
  private async limitByIp(ip: string, action: string, max: number = 3) {
    if (!ip) {
      return;
    }
    /** 频控键 */
    const key = `limit:ip:${action}:${ip}`;
    /** 已请求次数 */
    const count = await this.redisSrv.incr(key);
    if (count === 1) {
      // 首次请求时设置计数有效期
      await this.redisSrv.expire(key, 60);
    }
    if (count > max) {
      /** 剩余限流秒数 */
      const ttl = (await this.redisSrv.ttl(key)) || 60;
      throw new RetryAfterException(`请求过于频繁，请${ttl}秒后再试！`, ttl);
    }
  }

  /**
   * 清理用户令牌
   *
   * @param userId 用户ID
   * @param options 清理选项
   * @param options.device 只清理该设备的令牌，注：不传表示清理该用户的全部令牌
   * @param options.keep 需要保留的令牌，注：形如 `<用户ID>:<随机码>`，改密时用于保留当前会话
   * @returns 清理的令牌数
   */
  private async purgeTokens(
    userId: number,
    options: { device?: string; keep?: string } = {},
  ): Promise<number> {
    /** 该用户全部令牌键，注：采用 scan 游标遍历，避免 keys 命令阻塞缓存服务 */
    const keys = await this.redisSrv.scanKeys(`token:${userId}:*`);
    /** 待删除令牌键 */
    const targets: string[] = [];
    for (const key of keys) {
      // 保留当前会话
      if (options.keep && key === `token:${options.keep}`) {
        continue;
      }
      // 限定在单一设备内，注：其它设备的登录不受影响；无设备字段的旧令牌视为可清理
      if (options.device) {
        /** 令牌详情 */
        const token = await this.redisSrv.hgetall(key);
        if (!sameDevice(token.device, options.device)) {
          continue;
        }
      }
      targets.push(key);
    }
    if (!targets.length) {
      return 0;
    }
    // 以管道批量清理，避免逐条串行等待
    const pipeline = this.redisSrv.pipeline();
    targets.forEach((key) => pipeline.del(key));
    await pipeline.exec();
    return targets.length;
  }

  /**
   * 约束单用户的并发设备数
   *
   * 注：设备标识由客户端生成，清缓存、换浏览器或换设备都会换出一个新标识；
   * 若不设上限，长期有效的令牌会无界堆积，故超出上限时按创建时间淘汰最旧的会话
   *
   * @param userId 用户ID
   * @param keep 本次签发的令牌，注：形如 `<用户ID>:<随机码>`，即使它排在最旧位置也不淘汰
   * @returns 淘汰的令牌数
   */
  private async trimTokens(userId: number, keep: string): Promise<number> {
    /** 该用户全部令牌键，注：采用 scan 游标遍历，避免 keys 命令阻塞缓存服务 */
    const keys = await this.redisSrv.scanKeys(`token:${userId}:*`);
    if (keys.length <= TOKEN_DEVICE_MAX) {
      return 0;
    }
    /** 令牌键与创建时间 */
    const rows: { key: string; createAt: number }[] = [];
    for (const key of keys) {
      /** 令牌详情 */
      const token = await this.redisSrv.hgetall(key);
      rows.push({ key, createAt: Number(token.createAt) || 0 });
    }
    // 按创建时间升序，最旧的会话优先淘汰
    rows.sort((a, b) => a.createAt - b.createAt);
    /** 待淘汰令牌键 */
    const targets = rows
      .map((row) => row.key)
      .filter((key) => key !== `token:${keep}`)
      .slice(0, keys.length - TOKEN_DEVICE_MAX);
    if (!targets.length) {
      return 0;
    }
    const pipeline = this.redisSrv.pipeline();
    targets.forEach((key) => pipeline.del(key));
    await pipeline.exec();
    return targets.length;
  }

  /**
   * 归一化登录IP
   *
   * 注：只放行 IPv4 与简化 IPv6，其余（空串、带端口、转发链脏值）一律丢弃，
   * 避免把非法值写进 inet 列导致更新直接 500
   *
   * @param ip 原始IP
   * @returns 可落库的IP，非法时为空串
   */
  private toIp(ip: string): string {
    /** 去空白后的IP */
    const value = (ip ?? '').trim();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
      return value;
    }
    if (value.includes(':') && /^[0-9a-f:.]{3,45}$/i.test(value)) {
      return value;
    }
    return '';
  }

  /**
   * 签发登录令牌
   *
   * 注：登录成功后统一走这里 —— 清该设备的旧令牌、写登录统计、记操作日志、签发新令牌，
   * 首次初始化与密码登录共用同一套语义
   *
   * @param userId 用户ID
   * @param operate 操作类型，注：login 或 setup
   * @param reqId 请求日志ID
   * @param ip 客户端IP
   * @param device 客户端上报的设备标识，注：缺失时归入统一分组
   * @returns 令牌信息
   */
  async issueToken(
    userId: number,
    operate: string,
    reqId: number = 0,
    ip: string = '',
    device: string = '',
  ) {
    /** 用户 */
    const user = await this.userRepository.findOne({
      select: {
        id: true,
        username: true,
        status: true,
        tokenValid: true,
        loginTimes: true,
        firstLoginAt: true,
      } as FindOptionsSelect<UserEntity>,
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException(`当前用户不存在！`);
    }
    if (!user.status) {
      throw new ForbiddenException('用户已被禁用！');
    }
    // 清理该设备上的旧令牌，注：只清理本设备 —— 同一设备重复登录仍只保留一个令牌，
    // 电脑、手机等其它设备的会话不受影响
    /** 设备标识，注：客户端缺失或乱填时归入统一分组 */
    const deviceId = normalizeDevice(device);
    await this.purgeTokens(user.id, { device: deviceId });
    /** 创建操作序号 */
    const operateId = await this.operateSrv.create('user', operate, user.id);
    /** 是否首次登录 */
    const first = !user.firstLoginAt;
    /** 登录时间 */
    const at = Date.now();
    /** 最后登录IP */
    const lastIp = this.toIp(ip);
    // 更新用户的登录统计信息
    const result = await this.userRepository.update(user.id, {
      ...(lastIp ? { lastLoginIp: lastIp } : {}),
      loginTimes: first ? 1 : user.loginTimes + 1,
      firstLoginAt: first ? at : user.firstLoginAt,
      lastLoginAt: at,
      lastSessionAt: at,
      update: {
        userId: user.id,
        operate,
        operateId,
        reqId,
        at,
      },
    });
    if (!result.affected) {
      throw new UnprocessableEntityException(`登录状态更新失败！`);
    }
    // 追加日志
    this.addLog(operateId);
    // 按用户设置的有效期签发令牌，注：0 表示长期有效
    const valid = this.normalizeValid(user.tokenValid);
    /** 令牌信息 */
    const token = await this.redisSrv.addCode(`token:${user.id}`, 60, valid, {
      id: user.id,
      valid,
    });
    /**
     * 令牌缓存键
     *
     * 注：键格式保持 `token:<用户ID>:<随机码>` 不变 —— 设备标识只作为哈希字段保存，
     * 请求头、令牌守卫、刷新与登出的语义都不受影响
     */
    const key = `token:${user.id}:${token.code}`;
    // 补写设备标识，注：管理端据此区分会话归属，登录时按它清理同一设备的旧令牌
    await this.redisSrv.hmset(key, 'device', deviceId);
    // 约束并发设备数，注：keep 传本次新签发的令牌，避免它自己被当作最旧会话淘汰
    await this.trimTokens(user.id, `${user.id}:${token.code}`);
    return token;
  }

  /**
   * 用户名查重
   *
   * 注：仅供注册/初始化页面使用，只返回是否存在，不暴露账号状态
   *
   * @param username 用户名
   * @param ip 客户端IP
   * @returns 查重结果
   */
  async check(username: string, ip: string = '') {
    // IP 级限流，防止被用来批量探测用户名
    await this.limitByIp(ip, 'check', CHECK_LIMIT_PER_MINUTE);
    /** 归一化用户名 */
    const name = this.normalizeUsername(username);
    if (!name) {
      return { exists: false };
    }
    return { exists: await this.userRepository.existsBy({ username: name }) };
  }

  /**
   * 用户名密码登录
   *
   * 注：失败一律返回「用户名或密码不正确」，账号不存在时也跑一次等价耗时的假校验，
   * 避免通过文案或响应时间探测账号是否存在
   *
   * @param value 登录信息，注：含客户端生成的设备标识
   * @param reqId 请求日志ID
   * @param ip 客户端IP
   * @returns 令牌信息
   */
  async login(value: LoginDto, reqId: number = 0, ip: string = '') {
    // IP 级限流，防止撞库
    await this.limitByIp(ip, 'login', LOGIN_LIMIT_PER_MINUTE);
    /** 归一化用户名 */
    const username = this.normalizeUsername(value.username);
    /** 账号锁定键 */
    const lockKey = `loginLock:${username}`;
    /** 锁定剩余秒数 */
    const lockTtl: number = await this.redisSrv.ttl(lockKey);
    if (lockTtl > 0) {
      throw new RetryAfterException(
        `密码错误次数过多，请${lockTtl}秒后再试！`,
        lockTtl,
      );
    }
    /** 用户，注：password 列 select:false，需显式指定 */
    const user = await this.userRepository.findOne({
      select: {
        id: true,
        username: true,
        password: true,
        status: true,
      },
      where: { username },
    });
    if (!user) {
      // 账号不存在：跑一次等价耗时的假校验，让两种失败不可区分
      await verifyPassword(value.password, DUMMY_HASH);
      throw new UnauthorizedException('用户名或密码不正确！');
    }
    if (!user.status) {
      throw new ForbiddenException('用户已被禁用！');
    }
    // 密码为空串的账号（手工导入或早期建号）引导到重置流程，而不是直接判密码错
    if (!user.password) {
      throw new ConflictException('该账号尚未设置密码，请先通过邮箱重置密码！');
    }
    /** 密码校验结果 */
    const ok = await verifyPassword(value.password, user.password);
    if (!ok) {
      /** 失败计数键 */
      const failKey = `loginFail:${username}`;
      /** 连续失败次数 */
      const fails = await this.redisSrv.incr(failKey);
      if (fails === 1) {
        await this.redisSrv.expire(failKey, LOGIN_FAIL_TTL);
      }
      if (fails >= LOGIN_FAIL_MAX) {
        // 达到上限：锁账号一段时间，并清掉计数（锁到期后可重新尝试）
        await this.redisSrv.set(lockKey, '1', 'EX', LOGIN_LOCK_TTL);
        await this.redisSrv.del(failKey);
        throw new RetryAfterException(
          `密码错误次数过多，请${LOGIN_LOCK_TTL}秒后再试！`,
          LOGIN_LOCK_TTL,
        );
      }
      throw new UnauthorizedException('用户名或密码不正确！');
    }
    // 登录成功，清空失败计数
    await this.redisSrv.del(`loginFail:${username}`);
    return this.issueToken(
      user.id,
      'login',
      reqId,
      ip,
      normalizeDevice(value.deviceId),
    );
  }

  /**
   * 修改密码（登录态）
   *
   * 注：保留当前令牌、作废该用户的其它令牌，避免改密把自己踢下线
   *
   * @param id 用户ID
   * @param value 改密信息
   * @param token 当前令牌，注：形如 `<用户ID>:<随机码>`
   * @param reqId 请求日志ID
   * @returns 响应报文
   */
  async password(
    id: number,
    value: PasswordDto,
    token: string = '',
    reqId: number = 0,
  ) {
    /** 用户，注：password 列 select:false，需显式指定 */
    const user = await this.userRepository.findOne({
      select: { id: true, username: true, password: true, status: true },
      where: { id },
    });
    if (!user) {
      throw new NotFoundException(`当前用户不存在！`);
    }
    if (!user.status) {
      throw new ForbiddenException('用户已被禁用！');
    }
    if (!user.password) {
      throw new ConflictException('该账号尚未设置密码，请先通过邮箱重置密码！');
    }
    // 先校验原密码，避免攻击者拿登录态直接改密
    if (!(await verifyPassword(value.oldPassword, user.password))) {
      // 注：这里必须用 400 而不是 401 —— 登录态是有效的，错的只是表单里的原密码；
      // 前端拦截器把非匿名请求的 401 一律当成「登录已过期」并踢回登录页，输错一次密码就被登出
      throw new BadRequestException('原密码不正确！');
    }
    if (value.oldPassword === value.newPassword) {
      throw new BadRequestException('新密码不能与原密码相同！');
    }
    // 新密码策略校验
    this.checkPassword(value.newPassword, user.username);
    /** 新密码哈希 */
    const password = await hashPassword(value.newPassword);
    /** 创建操作序号 */
    const operateId = await this.operateSrv.create('user', 'password', id);
    /** 修改时间 */
    const at = Date.now();
    // 更新密码与修改时间
    const result = await this.userRepository.update(id, {
      password,
      passwordAt: at,
      update: { userId: id, operate: 'password', operateId, reqId, at },
    });
    if (!result.affected) {
      throw new UnprocessableEntityException(`密码修改失败！`);
    }
    // 追加日志
    this.addLog(operateId);
    // 保留当前会话，作废其它会话
    const purged = await this.purgeTokens(id, { keep: token });
    return {
      code: 0,
      msg: purged
        ? `密码修改成功，已退出${purged}个其它会话！`
        : `密码修改成功！`,
    };
  }

  /**
   * 发送重置密码验证码
   *
   * 注：邮箱不存在或账号被禁用时同样返回统一文案且不发送邮件，避免被用来探测账号
   *
   * @param email 邮箱
   * @param ip 客户端IP
   * @returns 响应报文
   */
  async sendResetCode(email: string, ip: string = '') {
    /** 归一化邮箱 */
    const mail = this.normalizeEmail(email);
    // IP 级限流，防止对多个邮箱并发轰炸邮件
    await this.limitByIp(ip, 'reset');
    /** 邮箱频控键 */
    const limitKey = `limit:reset:${mail}`;
    /** 频控标记，注：1分钟内同一邮箱只允许发送一次 */
    const locked = await this.redisSrv.set(limitKey, '1', 'EX', 60, 'NX');
    if (!locked) {
      /** 剩余限流秒数 */
      const retryAfter = (await this.redisSrv.ttl(limitKey)) || 60;
      throw new RetryAfterException(
        `验证码发送过于频繁，请${retryAfter}秒后再试！`,
        retryAfter,
      );
    }
    /** 统一文案 */
    const msg = `如果该邮箱已绑定账号，验证码已发送，有效期${RESET_VALID_MINUTES}分钟，请及时使用！`;
    /** 用户 */
    const user = await this.userRepository.findOne({
      select: { id: true, email: true, status: true },
      where: { email: mail },
    });
    if (!user || !user.status) {
      return { code: 0, msg };
    }
    /** 验证码 */
    const captcha = random(6, 'number');
    /** 缓存键，注：以邮箱为键，避免再维护一层序列码映射 */
    const key = `reset:${mail}`;
    /** 当前时间 */
    const at = Date.now();
    /** 业务过期时间 */
    const expired = at + RESET_VALID_MINUTES * 60000;
    // 缓存验证码与失败计数
    await this.redisSrv.hmset(key, {
      id: user.id,
      email: mail,
      captcha,
      fails: 0,
      expired,
      createAt: at,
      updateAt: at,
    });
    // 业务有效期外额外留 30 秒缓冲，避免前端刚拿到就过期
    await this.redisSrv.pexpireat(key, expired + 30000);
    /** 邮件内容 */
    const mailBody: Email = {
      to: mail,
      subject: '个人量化工具的重置密码验证码',
      html: `<p>个人量化工具的重置密码验证码</p><p>验证码：<b>${captcha}</b></p><p>该验证码有效期只有${RESET_VALID_MINUTES}分钟，请及时使用！</p>`,
    };
    // 发送邮件
    await this.emailSrv.send(mailBody);
    return { code: 0, msg };
  }

  /**
   * 通过邮箱验证码重置密码
   *
   * @param value 重置信息
   * @param reqId 请求日志ID
   * @returns 响应报文
   */
  async reset(value: ResetDto, reqId: number = 0) {
    /** 归一化邮箱 */
    const mail = this.normalizeEmail(value.email);
    /** 缓存键 */
    const key = `reset:${mail}`;
    /** 缓存数据 */
    const cache: Record<string, string> = await this.redisSrv.hgetall(key);
    if (!cache || !cache.id) {
      throw new BadRequestException('验证码已失效或已过期，请重新获取！');
    }
    // 业务有效期校验，注：hgetall 返回全 string，需显式转换为数字比较
    if (Number(cache.expired) < Date.now()) {
      await this.redisSrv.del(key);
      throw new BadRequestException('验证码已失效或已过期，请重新获取！');
    }
    if (String(cache.captcha) !== String(value.code ?? '').trim()) {
      /** 连续失败次数 */
      const fails = await this.redisSrv.hincrby(key, 'fails', 1);
      if (fails >= RESET_FAIL_MAX) {
        // 失败次数超限，销毁该验证码，防止被暴力破解
        await this.redisSrv.del(key);
        throw new HttpException(
          '验证码错误次数过多，请重新获取验证码！',
          HttpStatus.GONE,
        );
      }
      throw new BadRequestException('验证码不正确！');
    }
    /** 用户 */
    const user = await this.userRepository.findOne({
      select: { id: true, username: true, status: true },
      where: { id: Number(cache.id) },
    });
    if (!user) {
      throw new NotFoundException('用户还未注册！');
    }
    if (!user.status) {
      throw new ForbiddenException('用户已被禁用！');
    }
    // 新密码策略校验
    this.checkPassword(value.password, user.username);
    /** 新密码哈希 */
    const password = await hashPassword(value.password);
    /** 创建操作序号 */
    const operateId = await this.operateSrv.create('user', 'reset', user.id);
    /** 重置时间 */
    const at = Date.now();
    // 更新密码与修改时间
    const result = await this.userRepository.update(user.id, {
      password,
      passwordAt: at,
      update: { userId: user.id, operate: 'reset', operateId, reqId, at },
    });
    if (!result.affected) {
      throw new UnprocessableEntityException(`密码重置失败！`);
    }
    // 追加日志
    this.addLog(operateId);
    // 删除验证码缓存并作废该用户的全部令牌
    await this.redisSrv.del(key);
    await this.purgeTokens(user.id);
    return { code: 0, msg: `密码已重置，请使用新密码登录！` };
  }

  /**
   * 用户注册
   *
   * 注：默认关闭（ALLOW_SIGNUP !== 'true' 时返回 410），账号由管理员或初始化流程创建
   *
   * @param value 用户注册信息
   * @param reqId 请求日志ID
   * @param ip 客户端IP
   * @returns 用户ID
   */
  async register(value: RegisterDto, reqId: number = 0, ip: string = '') {
    // 自助注册开关，默认关闭
    if (process.env.ALLOW_SIGNUP !== 'true') {
      throw new HttpException('系统已关闭自助注册！', HttpStatus.GONE);
    }
    // IP 级限流，防止注册接口被刷
    await this.limitByIp(ip, 'register');
    /** 归一化并校验用户名 */
    const username = this.checkUsername(value.username);
    // 密码策略校验
    this.checkPassword(value.password, username);
    /** 归一化邮箱 */
    const email = this.toEmail(value.email);
    // 邮箱唯一性校验，注：邮箱为可选资料，未填时跳过
    if (email) {
      /** 邮箱存在标记 */
      const existMail = await this.userRepository.existsBy({ email });
      if (existMail) {
        throw new ConflictException(`邮箱${email}已被注册！`);
      }
    }
    /** 用户名存在标记 */
    const exist = await this.userRepository.existsBy({ username });
    if (exist) {
      throw new ConflictException(`用户名${username}已被占用！`);
    }
    /** 当前用户数 */
    const count = await this.userRepository.count();
    if (count >= USER_MAX) {
      throw new ConflictException(
        `当前系统限制最大用户数为${USER_MAX}，已关闭注册！`,
      );
    }
    /** 密码哈希 */
    const password = await hashPassword(value.password);
    /** 创建操作序号 */
    const operateId = await this.operateSrv.create('user', 'register', 0);
    /** 注册时间 */
    const at = Date.now();
    /** 用户数据 */
    const data: Partial<UserEntity> = {
      username,
      password,
      passwordAt: at,
      email,
      name: (value.name ?? '').trim() || username,
      // 头像只能来自上传接口，注册时一律留空（登录后再上传）
      avatar: '',
      roles: [],
      status: true,
      create: { userId: 0, at } as CreateEntity,
      update: {
        userId: 0,
        operate: 'register',
        operateId,
        reqId,
        at,
      } as UpdateEntity,
    };
    /** 操作结果 */
    let result: InsertResult;
    try {
      result = await this.userRepository.insert(data);
    } catch (error) {
      // 并发注册时唯一索引冲突（PostgreSQL 23505），转为 409 而非 500
      const code =
        (error as { code?: string; driverError?: { code?: string } })?.code ??
        (error as { driverError?: { code?: string } })?.driverError?.code;
      if (code === '23505') {
        throw new ConflictException(`用户名${username}或邮箱已被占用！`);
      }
      throw error;
    }
    if (result.identifiers.length) {
      // 追加日志
      this.addLog(operateId);
      return Number(result.identifiers[0].id);
    }
    throw new UnprocessableEntityException(`用户${username}注册失败！`);
  }

  /**
   * 发送更换邮箱验证码
   *
   * 注 1：验证码发到**新邮箱**，本方法不落库 —— 邮箱要等 `confirmEmail` 校验通过才真正改绑，
   *      安全前提是「能收到新邮箱的信件才算拥有它」；改成验证码只是把验证动作留在当前会话内，
   *      不再需要跨设备点链接
   * 注 2：频控按**用户**记（60 秒一次），换着目标邮箱刷也绕不过去；另有 IP 级限流挡多账号并发轰炸
   * 注 3：不校验原密码 —— 能拿到登录态即可发起改绑，改绑本身不改密码、也不影响现有会话
   *
   * @param id 用户ID
   * @param email 新邮箱
   * @param ip 客户端IP
   * @returns 响应报文
   */
  async sendEmailCode(id: number, email: string, ip: string = '') {
    // IP 级限流，防止验证码邮件被刷
    await this.limitByIp(ip, 'email');
    /** 用户 */
    const user = await this.show(id, 'status');
    if (!user) {
      throw new NotFoundException(`当前用户不存在！`);
    }
    if (!user.status) {
      throw new ForbiddenException('用户已被禁用！');
    }
    // 邮箱归一化，与登录/注册保持一致
    email = this.normalizeEmail(email);
    if (email === (user.email ?? '')) {
      throw new UnprocessableEntityException(`邮箱并未发生变化，无需修改！`);
    }
    /** 用户存在标记 */
    const exist = await this.userRepository.existsBy({ email });
    // 邮箱被其他用户使用
    if (exist) {
      throw new ConflictException(`邮箱${email}已被使用，无法修改！`);
    }
    /** 发送频控键，注：按用户计数，换目标邮箱刷不过去 */
    const limitKey = `limit:email:${id}`;
    /** 频控标记，注：60 秒内同一账号只允许发送一次 */
    const locked = await this.redisSrv.set(limitKey, '1', 'EX', 60, 'NX');
    if (!locked) {
      /** 剩余限流秒数 */
      const retryAfter = (await this.redisSrv.ttl(limitKey)) || 60;
      throw new RetryAfterException(
        `验证码发送过于频繁，请${retryAfter}秒后再试！`,
        retryAfter,
      );
    }
    /** 验证码，注：与找回密码同样是 6 位数字 */
    const captcha = random(6, 'number');
    /** 缓存键，注：按用户维度 —— 一个账号同时只保留一个待确认的邮箱 */
    const key = `email:${id}`;
    /** 当前时间 */
    const at = Date.now();
    /** 业务过期时间 */
    const expired = at + EMAIL_CHANGE_VALID_MINUTES * 60000;
    // 缓存验证码与失败计数，注：目标邮箱一并缓存，确认时必须与之匹配
    await this.redisSrv.hmset(key, {
      id,
      email,
      captcha,
      fails: 0,
      expired,
      createAt: at,
      updateAt: at,
    });
    // 业务有效期外额外留 30 秒缓冲，避免前端刚拿到就过期
    await this.redisSrv.pexpireat(key, expired + 30000);
    /** 邮件内容 */
    const mailBody: Email = {
      to: email,
      subject: '个人量化工具的更换邮箱验证码',
      html: `<p>个人量化工具的更换邮箱验证码</p><p>验证码：<b>${captcha}</b></p><p>该验证码有效期只有${EMAIL_CHANGE_VALID_MINUTES}分钟，请及时使用！</p>`,
    };
    // 发送邮件
    await this.emailSrv.send(mailBody);
    return {
      code: 0,
      msg: `验证码已发送至${email}，有效期${EMAIL_CHANGE_VALID_MINUTES}分钟，请及时使用！`,
    };
  }

  /**
   * 确认更换邮箱
   *
   * 注 1：验证码与目标邮箱必须同时匹配缓存 —— 期间用户改过邮箱的话，旧验证码不能直接用来改绑
   * 注 2：验证码错误累计到上限直接销毁，防止 6 位数字被穷举
   * 注 3：落库前再查一次占用，避免这两分钟里邮箱被别的账号抢注
   *
   * @param id 用户ID
   * @param value 确认信息
   * @param reqId 请求日志ID
   * @returns 响应报文
   */
  async confirmEmail(id: number, value: EmailConfirmDto, reqId: number = 0) {
    /** 归一化邮箱 */
    const email = this.normalizeEmail(value.email);
    /** 缓存键 */
    const key = `email:${id}`;
    /** 缓存数据 */
    const cache: Record<string, string> = await this.redisSrv.hgetall(key);
    if (!cache || !cache.email) {
      throw new BadRequestException('验证码已失效或已过期，请重新获取！');
    }
    // 业务有效期校验，注：hgetall 返回全 string，需显式转换为数字比较
    if (Number(cache.expired) < Date.now()) {
      await this.redisSrv.del(key);
      throw new BadRequestException('验证码已失效或已过期，请重新获取！');
    }
    if (cache.email !== email) {
      throw new BadRequestException('验证码与该邮箱不匹配，请重新获取验证码！');
    }
    if (String(cache.captcha) !== String(value.code ?? '').trim()) {
      /** 连续失败次数 */
      const fails = await this.redisSrv.hincrby(key, 'fails', 1);
      if (fails >= EMAIL_CHANGE_FAIL_MAX) {
        // 失败次数超限，销毁该验证码，防止被暴力破解
        await this.redisSrv.del(key);
        throw new HttpException(
          '验证码错误次数过多，请重新获取验证码！',
          HttpStatus.GONE,
        );
      }
      throw new BadRequestException('验证码不正确！');
    }
    /** 用户 */
    const user = await this.userRepository.findOne({
      select: {
        id: true,
        email: true,
        status: true,
      } as FindOptionsSelect<UserEntity>,
      where: { id },
    });
    if (!user) {
      throw new NotFoundException('用户还未注册！');
    }
    if (!user.status) {
      throw new ForbiddenException('用户已被禁用！');
    }
    /** 占用标记，注：待确认期间邮箱可能被他人占用 */
    const exists = await this.userRepository.existsBy({ email });
    if (exists) {
      throw new ConflictException(`邮箱${email}已被使用，无法修改！`);
    }
    /** 创建操作序号 */
    const operateId = await this.operateSrv.create('user', 'email', id);
    /** 修改时间 */
    const at = Date.now();
    // 更新用户邮箱
    const result = await this.userRepository.update(id, {
      email,
      update: {
        userId: id,
        operate: 'chgemail',
        operateId,
        reqId,
        at,
      },
    });
    if (!result.affected) {
      throw new UnprocessableEntityException(`邮箱修改失败！`);
    }
    // 追加日志
    this.addLog(operateId);
    // 删除验证码缓存，注：一个验证码只能用一次
    await this.redisSrv.del(key);
    return { code: 0, msg: `绑定邮箱已修改为${email}！` };
  }

  /**
   * 修改用户的最后会话时间
   *
   * @param id 用户ID
   */
  async session(id: number) {
    await this.userRepository.update(id, { lastSessionAt: Date.now() });
  }
}
