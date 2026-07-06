import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';

export const Schema = z
  .object({
    视角: z
      .record(
        z.string().describe('视角名'),
        z
          .object({
            x: z.coerce.number().prefault(0),
            y: z.coerce.number().prefault(0),
            z: z.coerce
              .number()
              .refine(value => value % 10 === 0, {
                message: '视角.z 必须是 10 的倍数，缩放等级使用 z+0 到 z+9',
              })
              .prefault(0),
            描述: z.string().prefault('暂无描述'),
            svg: z.string().prefault('<svg></svg>'),
          })
          .prefault({}),
      )
      .prefault({}),

    基准层: z
      .record(
        z.string().describe('基准z'),
        z
          .object({
            层名: z.string().prefault('未命名基准层'),
            待处理的跨层变化: z
              .record(
                z.string().describe('任务ID'),
                z
                  .object({
                    名字: z.string().prefault('未命名变化'),
                    描述: z.string().prefault('无'),
                    svg: z.string().prefault('<svg></svg>'),
                  })
                  .prefault({}),
              )
              .prefault({}),
          })
          .prefault({}),
      )
      .prefault({}),

    环境: z
      .record(
        z.string().describe('z坐标'),
        z
          .record(
            z.string().describe('y坐标'),
            z
              .record(
                z.string().describe('x坐标'),
                z
                  .object({
                    名字: z.string().prefault('未知物品'),
                    描述: z.string().prefault('待更新'),
                    svg: z.string().prefault('<svg></svg>'),
                    待处理的坐标冲突: z
                      .record(
                        z.string().describe('冲突ID'),
                        z
                          .object({
                            名字: z.string().prefault('未命名冲突'),
                            描述: z.string().prefault('无'),
                            svg: z.string().prefault('<svg></svg>'),
                          })
                          .prefault({}),
                      )
                      .prefault({}),
                  })
                  .prefault({}),
              )
              .prefault({}),
          )
          .prefault({}),
      )
      .prefault({}),

    动物: z
      .record(
        z.string().describe('z坐标'),
        z
          .record(
            z.string().describe('y坐标'),
            z
              .record(
                z.string().describe('x坐标'),
                z
                  .object({
                    名字: z.string().prefault('未知物品'),
                    描述: z.string().prefault('待更新'),
                    svg代码数据: z.string().prefault('<svg></svg>'),
                  })
                  .prefault({}),
              )
              .prefault({}),
          )
          .prefault({}),
      )
      .prefault({}),
  })
  .prefault({});

$(() => {
  registerMvuSchema(Schema);
});
