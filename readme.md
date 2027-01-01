<details>
<summary><b>正在做的实验</b>（点击展开）</summary>

[swanlab.cn/@lmliheng](https://swanlab.cn/@lmliheng)

<!-- swanlab:auto:start -->
| 实验 | 简介 | Loss 曲线 |
| --- | --- | --- |
| [**Adelie2**](https://swanlab.cn/@lmliheng/Adelie2) | 总参数 3B，MoE(32 个路由专家，top\_k = 2，d\_expert = 1024) ，激活参数 0.5B，上下文 8k，数据 60B tokens，采用 swiglu，分组查询注意力头 + 旋转位置编码 RoPE + QK norm， 线性注意力 + 少数标准注意力, 基于华为Ascend 910 A3。算力用在预训练和指令微调 | <a href="https://swanlab.cn/@lmliheng/Adelie2"><img src="https://profile-cards-hazel-gamma.vercel.app/api/swanloss?user=lmliheng&amp;project=Adelie2&amp;metric=loss" alt="Adelie2 loss 曲线" width="300"></a> |
| [**Adelie-VL**](https://swanlab.cn/@lmliheng/Adelie-VL) | Adelie2 外挂视觉编码器。分阶段冻结训练，先对齐映射层（冻结 ViT 和 LLM，只训 projector），后做多模态指令微调（共享解冻 LLM 或 LoRA，学习率调小，并混入一部分纯文本数据防遗忘） | — |
| [**Adelie**](https://swanlab.cn/@lmliheng/Adelie) | 0.5B-base 语言模型(稠密，标准多头注意力，绝对相对位置，1k上下文), 全中文数据(skypine 150B)，基于华为Ascend 910\*2，预训练部分 | <a href="https://swanlab.cn/@lmliheng/Adelie"><img src="https://profile-cards-hazel-gamma.vercel.app/api/swanloss?user=lmliheng&amp;project=Adelie&amp;metric=loss" alt="Adelie loss 曲线" width="300"></a> |
<!-- swanlab:auto:end -->

</details>

<details>
<summary>最近在做什么（点击展开）</summary>

![最近在做什么](https://profile-cards-hazel-gamma.vercel.app/api/activity?user=lmliheng)

</details>

![贡献图](https://profile-cards-hazel-gamma.vercel.app/api/contrib?user=lmliheng)

<sub>[service/](service/) 实时渲染 · 缓存 5 分钟 · 深浅色跟随系统</sub>
