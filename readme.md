**正在做的实验**：[swanlab.cn/@lmliheng](https://swanlab.cn/@lmliheng)

<!-- swanlab:auto:start -->
**Adelie2**：总参数 3B，MoE(32 个路由专家，top\_k = 2，d\_expert = 1024) ，激活参数 0.5B，上下文 8k，数据 60B tokens，采用 swiglu，分组查询注意力头 + 旋转位置编码 RoPE + QK 归一化（QK norm）， 线性注意力 + 少数标准注意力, 基于华为Ascend 910 A3，预训练和指令微调

<details>
<summary>Adelie2 loss 曲线（点击展开）</summary>

[![Adelie2 loss 曲线](https://profile-cards-hazel-gamma.vercel.app/api/swanloss?user=lmliheng&project=Adelie2&metric=loss)](https://swanlab.cn/@lmliheng/Adelie2)

</details>

**Adelie**：0.5B-base 语言模型(稠密，标准多头注意力，绝对相对位置，1k上下文), 全中文数据(skypine 150B)，基于华为Ascend 910\*2，预训练部分

<details>
<summary>Adelie loss 曲线（点击展开）</summary>

[![Adelie loss 曲线](https://profile-cards-hazel-gamma.vercel.app/api/swanloss?user=lmliheng&project=Adelie&metric=loss)](https://swanlab.cn/@lmliheng/Adelie)

</details>

<!-- swanlab:auto:end -->

<details>
<summary>最近在做什么（点击展开）</summary>

![最近在做什么](https://profile-cards-hazel-gamma.vercel.app/api/activity?user=lmliheng)

</details>

![贡献图](https://profile-cards-hazel-gamma.vercel.app/api/contrib?user=lmliheng)

<sub>[service/](service/) 实时渲染 · 缓存 5 分钟 · 深浅色跟随系统</sub>
