// The Java class behind every swerve drive: CTRE's drivetrain as a subsystem of the robot library, with PathPlanner. It is the
// same in all projects. What a project chooses is in the file that swerve.ts writes.
//
// Its names are those of Phoenix 26.70.0-alpha-2, PathPlannerLib 2027.0.0-alpha-4.1 and WPILib 2027 alpha 7. See
// docs/PLAN.md, Phase 8, for how it was tried.
export const SWERVE_SUBSYSTEM = `import static org.wpilib.units.Units.MetersPerSecond;
import static org.wpilib.units.Units.RadiansPerSecond;

import com.ctre.phoenix6.Utils;
import com.ctre.phoenix6.hardware.CANcoder;
import com.ctre.phoenix6.hardware.TalonFX;
import com.ctre.phoenix6.swerve.SwerveDrivetrain;
import com.ctre.phoenix6.swerve.SwerveDrivetrainConstants;
import com.ctre.phoenix6.swerve.SwerveModuleConstants;
import com.ctre.phoenix6.swerve.SwerveRequest;
import com.pathplanner.lib.commands.FollowPathCommand;
import com.pathplanner.lib.commands.PathfindingCommand;
import com.pathplanner.lib.config.PIDConstants;
import com.pathplanner.lib.config.RobotConfig;
import com.pathplanner.lib.controllers.PPHolonomicDriveController;
import com.pathplanner.lib.path.PathConstraints;
import com.pathplanner.lib.path.PathPlannerPath;
import com.pathplanner.lib.pathfinding.Pathfinding;
import com.pathplanner.lib.trajectory.PathPlannerTrajectoryState;
import com.pathplanner.lib.util.DriveFeedforwards;
import com.pathplanner.lib.util.FlippingUtil;
import dev.doglog.DogLog;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;
import org.redtierobotics.lib.subsystem.Subsystem;
import org.redtierobotics.lib.subsystem.statemachine.State;
import org.wpilib.driverstation.Alliance;
import org.wpilib.driverstation.MatchState;
import org.wpilib.driverstation.RobotState;
import org.wpilib.driverstation.XboxController;
import org.wpilib.math.geometry.Pose2d;
import org.wpilib.math.geometry.Rotation2d;
import org.wpilib.math.geometry.Translation2d;
import org.wpilib.math.kinematics.ChassisVelocities;
import org.wpilib.math.trajectory.TrapezoidProfile;
import org.wpilib.system.Notifier;
import org.wpilib.system.RobotController;
import org.wpilib.system.Timer;
import org.wpilib.units.measure.AngularVelocity;
import org.wpilib.units.measure.LinearVelocity;

/**
 * A swerve drive as a subsystem: CTRE's drivetrain with substates. PathPlanner follows the paths. Its commands run inside
 * the substates, without a command scheduler.
 *
 * <p>Robot code can use everything that CTRE's drivetrain has, such as {@code seedFieldCentric()}, {@code resetPose(pose)}
 * and {@code addVisionMeasurement(pose, timestamp)}.
 */
public final class SwerveSubsystem extends SwerveDrivetrain<TalonFX, TalonFX, CANcoder> implements Subsystem {
	private static final double LOOP_SECONDS = 0.02;
	private static final double SIMULATION_SECONDS = 0.004;
	private static final double NEAR_METERS = 0.5; // PathPlanner looks for no way to a point that is closer
	private static final int MODULES = 4;

	/**
	 * How paths and points are followed.
	 *
	 * @param positionGain meters per second for each meter that the robot is off
	 * @param rotationGain radians per second for each radian that the robot is off
	 * @param pointTolerance how close to a point counts as there, in meters
	 * @param headingTolerance how close to its heading counts as there
	 */
	public record Following(double positionGain, double rotationGain, double pointTolerance, Rotation2d headingTolerance) {}

	private final String key;
	private final LinearVelocity fullSpeed;
	private final Following following;
	private final PPHolonomicDriveController controller;
	private final SwerveRequest.ApplyRobotVelocity followRequest = new SwerveRequest.ApplyRobotVelocity();
	private final Map<String, State> substates = new LinkedHashMap<>();
	private RobotConfig robotConfig; // read for the first path or point
	private boolean knowsForward;
	private Notifier simulation;

	public SwerveSubsystem(
			String key,
			LinearVelocity fullSpeed,
			Following following,
			SwerveDrivetrainConstants constants,
			SwerveModuleConstants<?, ?, ?>... modules) {
		super(TalonFX::new, TalonFX::new, CANcoder::new, constants, modules);
		this.key = key;
		this.fullSpeed = fullSpeed;
		this.following = following;
		controller = new PPHolonomicDriveController(
				new PIDConstants(following.positionGain(), 0, 0), new PIDConstants(following.rotationGain(), 0, 0));
		if (Utils.isSimulation()) {
			simulate();
		}
	}

	/* ---- Substates ---- */
	/** Adds a substate that {@link #getSubstate} and {@link #getSubstates} return. */
	public void addSubstate(State substate) {
		addSubstate(substate.getName(), substate);
	}

	/** Adds a substate under a name of its own, such as one from robot code. */
	public void addSubstate(String name, State substate) {
		if (substates.putIfAbsent(name, substate) != null) {
			throw new IllegalArgumentException(key + " already has a substate named " + name);
		}
	}

	public State getSubstate(String name) {
		State substate = substates.get(name);
		if (substate == null) {
			throw new IllegalArgumentException(key + " has no substate named " + name + ", only " + substates.keySet());
		}
		return substate;
	}

	/** All substates, to register the drive with a state machine. */
	public Set<State> getSubstates() {
		return new LinkedHashSet<>(substates.values());
	}

	/** Whether the drive has reached the end of the path or the point of this substate since it was entered. */
	public boolean isFinished(String name) {
		return ((EndingState) getSubstate(name)).isFinished();
	}

	/**
	 * The left stick moves the robot, the right stick turns it.
	 *
	 * @param fieldCentric whether forward is away from the driver, instead of where the robot faces
	 * @param speed part of the full speed, from 0 to 1
	 */
	public State drive(String name, int controllerPort, boolean fieldCentric, double speed, AngularVelocity turnRate, double deadband) {
		XboxController sticks = new XboxController(controllerPort);
		sticks.setLeftXDeadband(deadband);
		sticks.setLeftYDeadband(deadband);
		sticks.setRightXDeadband(deadband);
		var fieldRequest = new SwerveRequest.FieldCentric();
		var robotRequest = new SwerveRequest.RobotCentric();
		double maxSpeed = fullSpeed.in(MetersPerSecond) * speed;
		double maxTurnRate = turnRate.in(RadiansPerSecond);
		return new RequestState(name, () -> {
			// Forward and left are positive on the field, but negative on the sticks.
			double x = -sticks.getLeftY() * maxSpeed;
			double y = -sticks.getLeftX() * maxSpeed;
			double turn = -sticks.getRightX() * maxTurnRate;
			return fieldCentric
					? fieldRequest.withVelocityX(x).withVelocityY(y).withRotationalRate(turn)
					: robotRequest.withVelocityX(x).withVelocityY(y).withRotationalRate(turn);
		});
	}

	/** Turns the wheels into an X, so that the robot is hard to push. */
	public State lockWheels(String name) {
		var request = new SwerveRequest.SwerveDriveBrake();
		return new RequestState(name, () -> request);
	}

	/** Gives the motors no output. */
	public State idle(String name) {
		var request = new SwerveRequest.Idle();
		return new RequestState(name, () -> request);
	}

	/**
	 * Follows a path from {@code deploy/pathplanner/paths} to its end, then stands still.
	 *
	 * @param mirrorForRed whether the path is mirrored for the red alliance
	 * @param startsHere whether the robot stands at the start of the path, and takes that as its position
	 */
	public State followPath(String name, String pathName, boolean mirrorForRed, boolean startsHere) {
		return new PathState(name, pathName, mirrorForRed, startsHere);
	}

	/**
	 * Drives to a point on the field, around the obstacles that PathPlanner knows, and stays there.
	 *
	 * @param mirrorForRed whether the point is mirrored for the red alliance
	 */
	public State goToPoint(String name, Pose2d point, boolean mirrorForRed, PathConstraints limits) {
		return new PointState(name, point, mirrorForRed, limits);
	}

	private abstract class DriveState implements State {
		private final String name;

		DriveState(String name) {
			this.name = name;
		}

		@Override
		public Subsystem getSubsystem() {
			return SwerveSubsystem.this;
		}

		@Override
		public String getName() {
			return name;
		}
	}

	/** Asks for the same thing in every loop. */
	private final class RequestState extends DriveState {
		private final Supplier<SwerveRequest> request;

		RequestState(String name, Supplier<SwerveRequest> request) {
			super(name);
			this.request = request;
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			setControl(request.get());
		}

		@Override
		public void periodic(Subsystem subsystem) {
			setControl(request.get());
		}
	}

	private abstract class EndingState extends DriveState {
		EndingState(String name) {
			super(name);
		}

		abstract boolean isFinished();
	}

	private final class PathState extends EndingState {
		private final BooleanSupplier isMirrored;
		private final PathPlannerPath path;
		private final Pose2d start; // null unless the robot stands there
		private final FollowPathCommand command;
		private boolean finished;

		PathState(String name, String pathName, boolean mirrorForRed, boolean startsHere) {
			super(name);
			path = readPath(pathName);
			isMirrored = () -> mirrorForRed && isRed() && !path.preventFlipping;
			start = startsHere ? path.getStartingHolonomicPose().orElseThrow(() -> new IllegalStateException(
					key + ": the path " + pathName + " has no starting rotation, so the robot cannot start there")) : null;
			command = new FollowPathCommand(
					path, SwerveSubsystem.this::pose, SwerveSubsystem.this::velocity, SwerveSubsystem.this::follow,
					controller, getRobotConfig(), isMirrored);
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			finished = false;
			if (start != null) {
				resetPose(isMirrored.getAsBoolean() ? FlippingUtil.flipFieldPose(start) : start);
			}
			command.initialize();
		}

		@Override
		public void periodic(Subsystem subsystem) {
			if (finished) {
				stop(); // also after a path that ends in motion, if nothing follows it
				return;
			}
			command.execute();
			if (command.isFinished()) {
				command.end(false);
				finished = true;
			}
		}

		@Override
		public void onExit(Subsystem subsystem) {
			if (!finished) {
				command.end(true);
			}
		}

		@Override
		boolean isFinished() {
			return finished;
		}
	}

	private final class PointState extends EndingState {
		private final Pose2d point;
		private final boolean mirrorForRed;
		private final PathConstraints limits;
		private Pose2d target;
		private PathfindingCommand command; // null once the robot is near
		private StraightWay lastPart; // null until then

		PointState(String name, Pose2d point, boolean mirrorForRed, PathConstraints limits) {
			super(name);
			this.point = point;
			this.mirrorForRed = mirrorForRed;
			this.limits = limits;
			getRobotConfig(); // so that a missing file is noticed when the robot starts
			Pathfinding.ensureInitialized();
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			target = mirrorForRed && isRed() ? FlippingUtil.flipFieldPose(point) : point;
			command = null;
			lastPart = null;
			if (pose().getTranslation().getDistance(target.getTranslation()) < NEAR_METERS) {
				goStraight();
				return;
			}
			stop(); // finding the way takes a moment
			command = new PathfindingCommand(
					target, limits, SwerveSubsystem.this::pose, SwerveSubsystem.this::velocity, SwerveSubsystem.this::follow,
					controller, getRobotConfig());
			command.initialize();
		}

		// PathPlanner ends when its time is over. This brings the robot exactly to the point.
		private void goStraight() {
			controller.reset(pose(), velocity());
			lastPart = new StraightWay(pose(), velocity(), target, limits);
		}

		@Override
		public void periodic(Subsystem subsystem) {
			if (command != null) {
				command.execute();
				if (command.isFinished()) {
					command.end(true); // does not stop the robot
					command = null;
					goStraight();
				}
			}
			if (lastPart != null) {
				follow(controller.calculateRobotRelativeSpeeds(pose(), lastPart.now()), DriveFeedforwards.zeros(MODULES));
			}
		}

		@Override
		public void onExit(Subsystem subsystem) {
			if (command != null) {
				command.end(true);
			}
		}

		@Override
		boolean isFinished() {
			return lastPart != null
					&& lastPart.isOver()
					&& pose().getTranslation().getDistance(target.getTranslation()) <= following.pointTolerance()
					&& Math.abs(target.getRotation().minus(pose().getRotation()).getRadians())
							<= following.headingTolerance().getRadians();
		}
	}

	/** A straight way to a pose that keeps to the limits. The robot turns on the way. */
	private static final class StraightWay {
		private final double startTime = Timer.getTimestamp();
		private final Pose2d start;
		private final Translation2d direction;
		private final TrapezoidProfile move;
		private final TrapezoidProfile.State moveStart;
		private final TrapezoidProfile.State moveEnd;
		private final TrapezoidProfile turn;
		private final TrapezoidProfile.State turnStart;
		private final TrapezoidProfile.State turnEnd;

		StraightWay(Pose2d start, ChassisVelocities robotVelocity, Pose2d end, PathConstraints limits) {
			this.start = start;
			Translation2d way = end.getTranslation().minus(start.getTranslation());
			double distance = way.getNorm();
			direction = distance > 1e-6 ? way.div(distance) : Translation2d.ZERO;
			ChassisVelocities velocity = robotVelocity.toFieldRelative(start.getRotation());
			move = new TrapezoidProfile(new TrapezoidProfile.Constraints(limits.maxVelocityMPS(), limits.maxAccelerationMPSSq()));
			moveStart = new TrapezoidProfile.State(0, velocity.vx * direction.getX() + velocity.vy * direction.getY());
			moveEnd = new TrapezoidProfile.State(distance, 0);
			turn = new TrapezoidProfile(
					new TrapezoidProfile.Constraints(limits.maxAngularVelocityRadPerSec(), limits.maxAngularAccelerationRadPerSecSq()));
			turnStart = new TrapezoidProfile.State(0, velocity.omega);
			turnEnd = new TrapezoidProfile.State(end.getRotation().minus(start.getRotation()).getRadians(), 0);
		}

		private double seconds() {
			return Timer.getTimestamp() - startTime;
		}

		/** Where the robot should be now, and how fast. */
		PathPlannerTrajectoryState now() {
			var moved = move.calculate(seconds(), moveStart, moveEnd);
			var turned = turn.calculate(seconds(), turnStart, turnEnd);
			var state = new PathPlannerTrajectoryState();
			state.pose = new Pose2d(
					start.getTranslation().plus(direction.times(moved.position)),
					start.getRotation().plus(new Rotation2d(turned.position)));
			state.fieldSpeeds = new ChassisVelocities(
					direction.getX() * moved.velocity, direction.getY() * moved.velocity, turned.velocity);
			return state;
		}

		boolean isOver() {
			return seconds() >= Math.max(move.timeLeftUntil(moveStart, moveEnd), turn.timeLeftUntil(turnStart, turnEnd));
		}
	}

	/* ---- Following ---- */
	private Pose2d pose() {
		return getState().Pose;
	}

	private ChassisVelocities velocity() {
		return getState().Velocity;
	}

	private void follow(ChassisVelocities robotVelocity, DriveFeedforwards feedforwards) {
		setControl(followRequest
				.withVelocity(robotVelocity.discretize(LOOP_SECONDS))
				.withWheelForceFeedforwardsX(feedforwards.robotRelativeForcesXNewtons())
				.withWheelForceFeedforwardsY(feedforwards.robotRelativeForcesYNewtons()));
	}

	private void stop() {
		follow(new ChassisVelocities(), DriveFeedforwards.zeros(MODULES));
	}

	private static boolean isRed() {
		return MatchState.getAlliance().orElse(Alliance.BLUE) == Alliance.RED;
	}

	private PathPlannerPath readPath(String pathName) {
		try {
			return PathPlannerPath.fromPathFile(pathName);
		} catch (Exception error) {
			throw new IllegalStateException(key + " cannot read deploy/pathplanner/paths/" + pathName + ".path", error);
		}
	}

	private RobotConfig getRobotConfig() {
		if (robotConfig == null) {
			try {
				robotConfig = RobotConfig.fromGUISettings();
			} catch (Exception error) {
				throw new IllegalStateException(
						key + " cannot read deploy/pathplanner/settings.json. Enter the robot settings in PathPlanner.", error);
			}
		}
		return robotConfig;
	}

	/* ---- In every loop ---- */
	@Override
	public String getKey() {
		return key;
	}

	/** Tells the drivetrain which way the driver looks. That does not change while the robot is enabled. */
	@Override
	public void periodic() {
		if (knowsForward && RobotState.isEnabled()) {
			return;
		}
		MatchState.getAlliance().ifPresent(alliance -> {
			setOperatorForwardDirection(alliance == Alliance.RED ? Rotation2d.PI : Rotation2d.ZERO);
			knowsForward = true;
		});
	}

	@Override
	public void log() {
		var state = getState();
		DogLog.log(key + "/Pose", state.Pose);
		DogLog.log(key + "/Velocity", state.Velocity);
		DogLog.log(key + "/ModuleVelocities", state.ModuleVelocities);
		DogLog.log(key + "/ModuleTargets", state.ModuleTargets);
	}

	private void simulate() {
		double[] last = {Utils.getCurrentTimeSeconds()};
		simulation = new Notifier(() -> {
			double now = Utils.getCurrentTimeSeconds();
			updateSimState(now - last[0], RobotController.getBatteryVoltage());
			last[0] = now;
		});
		simulation.setName(key);
		simulation.startPeriodic(SIMULATION_SECONDS);
	}

	@Override
	public void close() {
		if (simulation != null) {
			simulation.close();
		}
		super.close();
	}
}
`;
