// The Java class that adds to the library's SwerveDriveSubsystem what the editor needs and the library does not have. Only
// the field differs between projects. What else a project chooses is in the file that swerve.ts writes.
import type { FieldShape } from "../season-fields.ts";
import { comment } from "./text.ts";

const inMeters = (length: number) => length.toFixed(2);

const MIRROR = `
	/** The same place on the side of the other alliance. This field is mirrored at the line in its middle. */
	private static Pose2d mirror(Pose2d pose) {
		return new Pose2d(FIELD_LENGTH - pose.getX(), pose.getY(), Rotation2d.PI.minus(pose.getRotation()));
	}
`;

// How a point of the blue alliance is written for the red one, measured from the red corner.
const FOR_RED = {
    rotated: { note: " The field looks the same from both.", point: "fromBlue", methods: "" },
    mirrored: { note: "", point: "turnAround(mirror(fromBlue))", methods: MIRROR },
};

export function swerveDriveCode({ name, length, width, symmetry }: FieldShape) {
    const forRed = FOR_RED[symmetry];
    return `import static org.wpilib.units.Units.Meters;
import static org.wpilib.units.Units.Radians;

import com.ctre.phoenix6.Utils;
import com.ctre.phoenix6.hardware.CANcoder;
import com.ctre.phoenix6.hardware.Pigeon3;
import com.ctre.phoenix6.hardware.TalonFX;
import com.ctre.phoenix6.swerve.SwerveDrivetrain;
import com.ctre.phoenix6.swerve.SwerveRequest;
import org.redtierobotics.lib.config.SwerveConfig;
import org.redtierobotics.lib.subsystem.Subsystem;
import org.redtierobotics.lib.subsystem.statemachine.State;
import org.redtierobotics.lib.subsystem.swerve.SwerveDriveSubsystem;
import org.wpilib.driverstation.Alliance;
import org.wpilib.driverstation.MatchState;
import org.wpilib.hardware.hal.SimBoolean;
import org.wpilib.math.geometry.Pose2d;
import org.wpilib.math.geometry.Rotation2d;
import org.wpilib.simulation.SimDeviceSim;
import org.wpilib.system.Notifier;
import org.wpilib.system.RobotController;
import org.wpilib.units.measure.Angle;
import org.wpilib.units.measure.Distance;

/**
 * The library's {@link SwerveDriveSubsystem} with more substates: points for both alliances, locked wheels and idle. It also
 * tells when a point is reached, and moves in simulation.
 */
public class SwerveDrive extends SwerveDriveSubsystem {
	private static final double FIELD_LENGTH = ${inMeters(length)}; // in meters, of ${comment(name)}
	private static final double FIELD_WIDTH = ${inMeters(width)};
	private static final double SIMULATION_SECONDS = 0.004; // faster than the loop, so that the gains behave as on the robot

	/** CTRE's drivetrain, for example for {@code seedFieldCentric()} or {@code resetPose(pose)}. */
	public final SwerveDrivetrain<TalonFX, TalonFX, CANcoder, Pigeon3> drivetrain;

	private final SwerveConfig config;
	private Notifier simulation; // null on a real robot

	public SwerveDrive(String key, SwerveConfig config) {
		super(key, config);
		this.config = config;
		drivetrain = config.drivetrain();
		if (Utils.isSimulation()) {
			// Of the library's class OutsideWorld. Null if the library is too old to have it.
			SimBoolean isSimulatedOutside = new SimDeviceSim("Monophonic World").getBoolean("connected");
			simulation = new Notifier(() -> {
				if (isSimulatedOutside == null || !isSimulatedOutside.get()) {
					drivetrain.updateSimState(SIMULATION_SECONDS, RobotController.getBatteryVoltage());
				}
			});
			simulation.startPeriodic(SIMULATION_SECONDS);
		}
	}

	/** Adds a substate under its own name. */
	public void addSubstate(State substate) {
		addSubstate(substate.getName(), substate);
	}

	/** Whether the robot is at the point of this substate, within the tolerances of the config. */
	public boolean isFinished(String name) {
		return isAligned(name, config.epsilonTranslation(), config.epsilonRotation());
	}

	/** Whether the robot is close enough to the point of this substate, whatever it does now. */
	public boolean isAligned(String name, Distance maxDistance, Angle headingTolerance) {
		if (!(getSubstate(name) instanceof GoToPoint point)) return false;
		Pose2d target = point.target();
		Pose2d pose = drivetrain.getState().Pose;
		Rotation2d turn = target.getRotation().minus(pose.getRotation());
		return pose.getTranslation().getDistance(target.getTranslation()) <= maxDistance.in(Meters)
				&& Math.abs(turn.getRadians()) <= headingTolerance.in(Radians);
	}

	/* ---- Substates ---- */
	/**
	 * Goes straight to a point.
	 *
	 * @param fromBlue the point, measured from the corner of the blue alliance
	 * @param mirrorForRed whether the red alliance goes to the same place on its own side
	 */
	public State goToPoint(String name, Pose2d fromBlue, boolean mirrorForRed) {
		// Phoenix measures from the corner of the red alliance.${forRed.note}
		Pose2d fromRed = turnAround(fromBlue);
		return new GoToPoint(
				this,
				name,
				new AlignToPoint(this, mirrorForRed ? ${forRed.point} : fromRed, name),
				new AlignToPoint(this, fromRed, name));
	}

	private static Pose2d turnAround(Pose2d pose) {
		return new Pose2d(
				FIELD_LENGTH - pose.getX(), FIELD_WIDTH - pose.getY(), pose.getRotation().plus(Rotation2d.PI));
	}
${forRed.methods}
	/** The wheels form an X, so that the robot is hard to push. */
	public State lockWheels(String name) {
		return new Hold(this, name, new SwerveRequest.SwerveDriveBrake());
	}

	/** The motors get no output. */
	public State idle(String name) {
		return new Hold(this, name, new SwerveRequest.Idle());
	}

	private record GoToPoint(SwerveDrive drive, String name, AlignToPoint forRed, AlignToPoint forBlue) implements State {
		private AlignToPoint forAlliance() {
			return MatchState.getAlliance().orElse(Alliance.BLUE) == Alliance.RED ? forRed : forBlue;
		}

		Pose2d target() {
			return forAlliance().point();
		}

		@Override
		public SwerveDrive getSubsystem() {
			return drive;
		}

		@Override
		public String getName() {
			return name;
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			forAlliance().onEnter(subsystem);
		}

		@Override
		public void periodic(Subsystem subsystem) {
			forAlliance().periodic(subsystem);
		}
	}

	private record Hold(SwerveDrive drive, String name, SwerveRequest request) implements State {
		@Override
		public SwerveDrive getSubsystem() {
			return drive;
		}

		@Override
		public String getName() {
			return name;
		}

		@Override
		public void periodic(Subsystem subsystem) {
			drive.drivetrain.setControl(request);
		}
	}
}
`;
}
