// 单元测试里的断言用中文原文；Node 的 navigator.language 是英文，这里固定成中文。英文译文另有专门的测试。
import { setLang } from '@/lib/i18n';

setLang('zh');
