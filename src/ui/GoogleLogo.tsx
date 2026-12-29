import { fileUrl } from "@/lib/files";

/**
 * The "G" out of the buttons that Google hands out, cut out as it is and on the white it has to stand on. Its colours, its size of 20 px and
 * the distances around it are given: https://developers.google.com/identity/branding-guidelines
 */
export const GoogleLogo = () => <img src={fileUrl("/img/google-g.webp")} width={20} height={20} alt="" draggable={false} />;
