// 外部依赖
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
// 内部依赖
import { OperateService } from '../operate/operate.service.js';
import { OptionService } from '../option/option.service.js';
import { QueueService } from '../queue/queue.service.js';
import { BUILTIN_ROLES } from './role.constant.js';
import { RoleEntity, RoleLogEntity } from './role.entity.js';
import { seedRoles } from './role.seed.js';

/** 角色服务 */
@Injectable()
export class RoleService
  extends OptionService<RoleEntity, RoleLogEntity>
  implements OnApplicationBootstrap
{
  protected keyName = 'id';
  protected name = 'role';
  /** 日志记录器 */
  private readonly logger = new Logger(RoleService.name);

  /**
   * 构造函数
   *
   * @param operateSrv 操作序号服务
   * @param queueSrv 队列服务
   * @param roleRepository 产品存储器
   * @param roleLogRepository 产品日志存储器
   */
  constructor(
    operateSrv: OperateService,
    queueSrv: QueueService,
    @InjectRepository(RoleEntity)
    protected readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(RoleLogEntity)
    protected readonly roleLogRepository: Repository<RoleLogEntity>,
  ) {
    super(operateSrv, queueSrv, roleRepository, roleLogRepository);
  }

  /**
   * 应用启动时补齐内置角色
   *
   * 注：管理员接口均以 admin 角色鉴权，缺少该角色时无人能进管理后台；
   * 而 `parent` / `student` 缺失会让「家长 / 学生」变成无人可用的空角色。
   * 三个角色在这里一次性补齐（`orIgnore`，不覆盖管理员改过的名称与说明），
   * 失败不影响服务启动，仅记录日志。
   */
  async onApplicationBootstrap() {
    await this.initRoles();
  }

  /**
   * 补齐内置角色
   */
  private async initRoles() {
    try {
      await seedRoles(this.roleRepository, Date.now());
      this.logger.log(
        `内置角色已就绪：${BUILTIN_ROLES.map((role) => role.id).join(' / ')}`,
      );
    } catch (error) {
      this.logger.error(
        `内置角色初始化失败（不影响服务启动）：${(error as Error).message}`,
      );
    }
  }

  /**
   * 角色排序
   *
   * @param values 排序后的角色信息
   * @param userId 操作用户ID
   * @param reqId 请求日志ID
   * @returns 角色主键值
   */
  async sort(
    values: Partial<RoleEntity>[],
    userId: number = 0,
    reqId: number = 0,
  ) {
    const operateId = await this.operateSrv.create(this.name, 'sort', userId);
    await this.roleRepository.save(
      values.map((value) => ({
        ...value,
        update: {
          userId,
          operate: 'sort',
          operateId,
          reqId,
          at: Date.now(),
        },
      })),
    );
    return { length: values.length };
  }
}
